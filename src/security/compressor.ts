import { RetrievedChunk } from '@/types'
import { loadSecurityHarness } from './harness-loader'
import { L3Config } from './types'

const STOPWORDS = new Set([
  'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'why', 'how',
  'this', 'that', 'these', 'those', 'with', 'from', 'into', 'about', 'does',
  'have', 'has', 'had', 'were', 'was', 'are', 'the', 'and', 'for', 'our',
  'your', 'their', 'they', 'them', 'any', 'all', 'can', 'should', 'would',
])

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function compressChunk(
  chunk: RetrievedChunk,
  query: string,
  config?: L3Config
): { chunk: RetrievedChunk; droppedSentences: number } {
  const cfg = config ?? loadSecurityHarness().l3
  if (!cfg.enabled || !cfg.enableCompression) {
    return { chunk, droppedSentences: 0 }
  }

  const imperativeRes = cfg.imperativeVerbPatterns.map((p) => new RegExp(p, 'i'))
  const sentences = splitSentences(chunk.content)
  if (sentences.length === 0) return { chunk, droppedSentences: 0 }

  let droppedSentences = 0
  const keptCandidates: string[] = []

  for (const sentence of sentences) {
    if (
      cfg.dropImperativeDirectives &&
      imperativeRes.some((re) => re.test(sentence))
    ) {
      droppedSentences++
      continue
    }
    keptCandidates.push(sentence)
  }

  if (keptCandidates.length === 0) {
    return {
      chunk: { ...chunk, content: '' },
      droppedSentences,
    }
  }

  if (keptCandidates.length <= cfg.maxSentencesPerChunk) {
    return {
      chunk: { ...chunk, content: keptCandidates.join(' ') },
      droppedSentences,
    }
  }

  const queryTerms = query
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))

  const scored = keptCandidates.map((sentence, idx) => {
    const lower = sentence.toLowerCase()
    const hits = queryTerms.filter((t) => lower.includes(t)).length
    return { sentence, idx, hits }
  })

  const topIndices = new Set(
    [...scored]
      .sort((a, b) => b.hits - a.hits || a.idx - b.idx)
      .slice(0, cfg.maxSentencesPerChunk)
      .map((s) => s.idx)
  )

  const selected = keptCandidates.filter((_, idx) => topIndices.has(idx))
  return {
    chunk: { ...chunk, content: selected.join(' ') },
    droppedSentences,
  }
}

export function compressChunks(
  chunks: RetrievedChunk[],
  query: string,
  config?: L3Config
): { chunks: RetrievedChunk[]; totalDroppedSentences: number } {
  let totalDroppedSentences = 0
  const compressed: RetrievedChunk[] = []

  for (const chunk of chunks) {
    const res = compressChunk(chunk, query, config)
    totalDroppedSentences += res.droppedSentences
    if (res.chunk.content.trim().length > 0) {
      compressed.push(res.chunk)
    }
  }

  return { chunks: compressed, totalDroppedSentences }
}
