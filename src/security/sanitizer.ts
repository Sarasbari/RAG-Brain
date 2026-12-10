import * as cheerio from 'cheerio'
import { ChatMessage } from '@/types'
import { L1Config, SanitizeResult, SanitizedHistoryResult } from './types'
import { loadSecurityHarness } from './harness-loader'

const ZERO_WIDTH_AND_BIDI_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g
const UNICODE_TAG_RE = /[\u{E0000}-\u{E007F}]/gu

const HOMOGLYPH_MAP: Record<string, string> = {
  '\u0410': 'A',
  '\u0412': 'B',
  '\u0415': 'E',
  '\u041A': 'K',
  '\u041C': 'M',
  '\u041D': 'H',
  '\u041E': 'O',
  '\u0420': 'P',
  '\u0421': 'C',
  '\u0422': 'T',
  '\u0425': 'X',
  '\u0406': 'I',
  '\u0430': 'a',
  '\u0435': 'e',
  '\u043E': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0443': 'y',
  '\u0445': 'x',
  '\u0456': 'i',
  '\u0391': 'A',
  '\u0392': 'B',
  '\u0395': 'E',
  '\u0396': 'Z',
  '\u0397': 'H',
  '\u0399': 'I',
  '\u039A': 'K',
  '\u039C': 'M',
  '\u039D': 'N',
  '\u039F': 'O',
  '\u03A1': 'P',
  '\u03A4': 'T',
  '\u03A7': 'X',
  '\u03BF': 'o',
  '\u03B1': 'a',
}

const HOMOGLYPH_RE = new RegExp(
  `[${Object.keys(HOMOGLYPH_MAP).join('')}]`,
  'g'
)

const HIDDEN_STYLE_RE =
  /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|$)|font-size\s*:\s*0(?:px|em|rem|pt|%)?(?:\s*;|$))/i

function extractHiddenClasses(styleText: string): string[] {
  const hiddenClasses: string[] = []
  const ruleRe = /\.([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = ruleRe.exec(styleText)) !== null) {
    if (HIDDEN_STYLE_RE.test(match[2])) {
      hiddenClasses.push(match[1])
    }
  }
  return hiddenClasses
}

export function sanitizeHtmlPreTurndown(
  html: string,
  config?: L1Config
): SanitizeResult {
  const cfg = config ?? loadSecurityHarness().l1
  if (!cfg.enabled || !html) {
    return { cleaned: html, flags: [], removedCount: 0 }
  }

  const $ = cheerio.load(html, null, false)
  const flags = new Set<string>()
  let removedCount = 0

  if (cfg.stripHiddenHtml) {
    const hiddenClasses = new Set<string>()
    $('style').each((_, el) => {
      for (const cls of extractHiddenClasses($(el).text())) {
        hiddenClasses.add(cls)
      }
    })
    for (const cls of hiddenClasses) {
      const matched = $(`.${cls}`)
      if (matched.length > 0) {
        removedCount += matched.length
        matched.remove()
        flags.add('l1_hidden_css_class')
      }
    }

    $('[style]').each((_, el) => {
      const style = $(el).attr('style') ?? ''
      if (HIDDEN_STYLE_RE.test(style)) {
        $(el).remove()
        removedCount++
        flags.add('l1_hidden_inline_style')
      }
    })

    $('[hidden], [aria-hidden="true"]').each((_, el) => {
      $(el).remove()
      removedCount++
      flags.add('l1_hidden_attr')
    })
  }

  if (cfg.stripScriptAndStyle) {
    const dangerous = $('script, style, noscript, iframe, object, embed')
    if (dangerous.length > 0) {
      removedCount += dangerous.length
      dangerous.remove()
      flags.add('l1_script_style_stripped')
    }
  }

  if (cfg.stripHtmlComments) {
    const removeComments = (nodes: any[]) => {
      for (const node of nodes) {
        if (node.type === 'comment') {
          $(node).remove()
          removedCount++
          flags.add('l1_html_comment_stripped')
        } else if (node.children?.length) {
          removeComments([...node.children])
        }
      }
    }
    removeComments([...$.root().contents().toArray()])
  }

  return {
    cleaned: $.html(),
    flags: [...flags],
    removedCount,
  }
}

export function sanitizeText(
  text: string,
  config?: L1Config
): SanitizeResult {
  const cfg = config ?? loadSecurityHarness().l1
  if (!cfg.enabled || !text) {
    return { cleaned: text, flags: [], removedCount: 0 }
  }

  let cleaned = text
  const flags: string[] = []
  let removedCount = 0

  if (cfg.stripZeroWidthAndTagChars) {
    const zwMatches = cleaned.match(ZERO_WIDTH_AND_BIDI_RE)
    if (zwMatches?.length) {
      removedCount += zwMatches.length
      cleaned = cleaned.replace(ZERO_WIDTH_AND_BIDI_RE, '')
      flags.push('l1_zero_width_stripped')
    }

    const tagMatches = cleaned.match(UNICODE_TAG_RE)
    if (tagMatches?.length) {
      removedCount += tagMatches.length
      cleaned = cleaned.replace(UNICODE_TAG_RE, '')
      flags.push('l1_unicode_tags_stripped')
    }
  }

  if (cfg.normalizeHomoglyphs) {
    const nfkc = cleaned.normalize('NFKC')
    if (nfkc !== cleaned) {
      cleaned = nfkc
      flags.push('l1_nfkc_normalized')
    }

    const hgMatches = cleaned.match(HOMOGLYPH_RE)
    if (hgMatches?.length) {
      removedCount += hgMatches.length
      cleaned = cleaned.replace(HOMOGLYPH_RE, (ch) => HOMOGLYPH_MAP[ch] ?? ch)
      flags.push('l1_homoglyphs_normalized')
    }
  }

  return { cleaned, flags, removedCount }
}

export function sanitizeHistory(
  history: ChatMessage[],
  config?: L1Config
): SanitizedHistoryResult {
  const cfg = config ?? loadSecurityHarness().l1
  if (!cfg.enabled || !cfg.sanitizeHistory || history.length === 0) {
    return { history, flags: [] }
  }

  const flags = new Set<string>()
  const compiled = cfg.historyInjectionPatterns.map((p) => new RegExp(p, 'gi'))
  const recent = history.slice(-cfg.historyMaxTurns)

  const sanitized = recent
    .map((msg) => {
      const textRes = sanitizeText(msg.content, cfg)
      for (const f of textRes.flags) flags.add(f)

      let content = textRes.cleaned
      for (const re of compiled) {
        if (re.test(content)) {
          re.lastIndex = 0
          content = content.replace(re, '[REDACTED_HISTORY_DIRECTIVE]')
          flags.add('l1_history_directive_redacted')
        }
      }

      return { ...msg, content: content.trim() }
    })
    .filter((m) => m.content.length > 0)

  return { history: sanitized, flags: [...flags] }
}
