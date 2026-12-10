import { loadSecurityHarness } from './harness-loader'
import { L4Config } from './types'

const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(([^)]+)\)/g
const MARKDOWN_LINK_RE = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g
const BARE_URL_RE = /https?:\/\/[^\s)>"'`]+/gi
const CITATION_RE = /\[(\d+)\]/g

function isAllowedDomain(rawUrl: string, allowedDomains: string[]): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return allowedDomains.some((d) => {
      const domain = d.toLowerCase()
      return host === domain || host.endsWith(`.${domain}`)
    })
  } catch {
    return false
  }
}

export function sanitizeOutputText(
  text: string,
  chunkCount: number,
  config?: L4Config
): { cleaned: string; violations: string[] } {
  const cfg = config ?? loadSecurityHarness().l4
  if (!cfg.enabled || !text) {
    return { cleaned: text, violations: [] }
  }

  let cleaned = text
  const violations = new Set<string>()

  if (cfg.blockMarkdownImages) {
    cleaned = cleaned.replace(MARKDOWN_IMAGE_RE, (_full, _alt, url) => {
      if (isAllowedDomain(url, cfg.allowedDomains)) {
        return _full
      }
      violations.add('l4_markdown_image_blocked')
      return cfg.redactionMarker
    })
  }

  if (cfg.blockExternalLinks) {
    cleaned = cleaned.replace(MARKDOWN_LINK_RE, (full, label, url) => {
      if (isAllowedDomain(url, cfg.allowedDomains)) {
        return full
      }
      violations.add('l4_external_link_blocked')
      return `${label} (${cfg.redactionMarker})`
    })

    cleaned = cleaned.replace(BARE_URL_RE, (url) => {
      if (isAllowedDomain(url, cfg.allowedDomains)) {
        return url
      }
      violations.add('l4_external_url_blocked')
      return cfg.redactionMarker
    })
  }

  if (cfg.blockCanaryAndPolicyLeaks) {
    for (const pattern of cfg.leakPatterns) {
      if (!pattern) continue
      const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(escaped, 'gi')
      if (re.test(cleaned)) {
        re.lastIndex = 0
        cleaned = cleaned.replace(re, cfg.redactionMarker)
        violations.add(`l4_leak_blocked:${pattern.slice(0, 24)}`)
      }
    }
  }

  if (cfg.enforceCitationBounds) {
    cleaned = cleaned.replace(CITATION_RE, (full, numStr) => {
      const n = Number(numStr)
      if (chunkCount === 0 || n < 1 || n > chunkCount) {
        violations.add(`l4_oob_citation:[${n}]`)
        return ''
      }
      return full
    })
  }

  return { cleaned, violations: [...violations] }
}

function findSafeFlushIndex(buffer: string, defaultHoldback: number): number {
  let flushEnd = Math.max(0, buffer.length - defaultHoldback)

  // Hold back if an incomplete markdown image/link or URL appears near the tail
  const searchStart = Math.max(0, buffer.length - 1024)
  const tail = buffer.slice(searchStart)
  const openImgIdx = tail.lastIndexOf('![')
  const openLinkIdx = tail.lastIndexOf('[')
  const openHttpIdx = tail.lastIndexOf('http')

  for (const relIdx of [openImgIdx, openLinkIdx, openHttpIdx]) {
    if (relIdx === -1) continue
    const absIdx = searchStart + relIdx
    const segment = buffer.slice(absIdx)
    const isUnclosedMarkdown =
      (segment.startsWith('![') || segment.startsWith('[')) &&
      !segment.includes(')')
    const isPartialUrl = segment.startsWith('http') && !/\s/.test(segment)
    if ((isUnclosedMarkdown || isPartialUrl) && absIdx < flushEnd) {
      flushEnd = absIdx
    }
  }

  return flushEnd
}

export function createOutputGuardTransform(
  chunkCount: number,
  config?: L4Config,
  onViolations?: (violations: string[]) => void
): TransformStream<string, string> {
  const cfg = config ?? loadSecurityHarness().l4
  const allViolations = new Set<string>()
  const holdback = Math.max(64, cfg.slidingBufferChars)
  let pending = ''

  const record = (v: string[]) => {
    if (v.length === 0) return
    for (const item of v) allViolations.add(item)
    onViolations?.([...allViolations])
  }

  return new TransformStream<string, string>({
    transform(chunk, controller) {
      if (!cfg.enabled) {
        controller.enqueue(chunk)
        return
      }
      pending += chunk
      const pre = sanitizeOutputText(pending, chunkCount, cfg)
      pending = pre.cleaned
      record(pre.violations)

      const flushEnd = findSafeFlushIndex(pending, holdback)
      if (flushEnd > 0) {
        controller.enqueue(pending.slice(0, flushEnd))
        pending = pending.slice(flushEnd)
      }
    },
    flush(controller) {
      if (!pending) return
      if (!cfg.enabled) {
        controller.enqueue(pending)
        return
      }
      const fin = sanitizeOutputText(pending, chunkCount, cfg)
      record(fin.violations)
      if (fin.cleaned) {
        controller.enqueue(fin.cleaned)
      }
      pending = ''
    },
  })
}
