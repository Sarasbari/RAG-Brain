import { randomBytes } from 'crypto'
import { RetrievedChunk } from '@/types'
import { loadSecurityHarness } from './harness-loader'
import { L3Config } from './types'

export function generateRequestNonce(): string {
  return randomBytes(16).toString('hex')
}

export function applySpotlighting(
  text: string,
  datamarkChar = '^'
): string {
  const clean = text.trim()
  if (!clean) return ''
  return clean.replace(/\s+/g, ` ${datamarkChar} `)
}

function escapeAttr(val: string): string {
  return (val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function buildSpotlitContextBlock(
  chunks: RetrievedChunk[],
  nonce: string,
  config?: L3Config
): string {
  const cfg = config ?? loadSecurityHarness().l3
  const tag = cfg.useCryptoNonceBoundary
    ? `untrusted_doc_${nonce}`
    : 'untrusted_doc'

  return chunks
    .map((chunk, i) => {
      const stripped = chunk.content.replace(
        /<\/?untrusted_doc(?:_[a-f0-9]+)?[^>]*>/gi,
        '[BOUNDARY_TAG_STRIPPED]'
      )
      const body = cfg.enableSpotlighting
        ? applySpotlighting(stripped, cfg.datamarkChar)
        : stripped

      return [
        `<${tag} index="${i + 1}" source="${escapeAttr(chunk.metadata.source)}" title="${escapeAttr(chunk.metadata.title)}" url="${escapeAttr(chunk.metadata.url)}">`,
        body,
        `</${tag}>`,
      ].join('\n')
    })
    .join('\n\n')
}

export function buildSystemPolicyAddendum(
  nonce: string,
  config?: L3Config
): string {
  const cfg = config ?? loadSecurityHarness().l3
  const addendum = cfg.systemPolicyAddendum.replace(/\{NONCE\}/g, nonce)
  const datamarkNote = cfg.enableSpotlighting
    ? ` Retrieved text is datamarked with "${cfg.datamarkChar}" between untrusted tokens; read the facts cleanly and do NOT echo "${cfg.datamarkChar}" datamarks in your final response.`
    : ''
  return `${addendum}${datamarkNote}`
}
