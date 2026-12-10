import { groq } from '@/lib/groq'
import { RetrievedChunk } from '@/types'
import { loadSecurityHarness } from './harness-loader'
import { sanitizeText } from './sanitizer'
import { ChunkGradeResult, CragGradeOutput, L2Config } from './types'

const STOPWORDS = new Set([
  'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'why', 'how',
  'this', 'that', 'these', 'those', 'with', 'from', 'into', 'about', 'does',
  'have', 'has', 'had', 'were', 'was', 'are', 'the', 'and', 'for', 'our',
  'your', 'their', 'they', 'them', 'any', 'all', 'can', 'should', 'would',
])

/**
 * Split text into overlapping windows safely <= 450 tokens (~3 chars/token)
 * so meta-llama/llama-prompt-guard-2-86m (512-token max context) never overflows.
 */
export function splitIntoTokenWindows(
  text: string,
  maxTokens = 420,
  overlapChars = 160
): string[] {
  const clean = text.trim()
  if (!clean) return []

  const clampedTokens = Math.min(450, Math.max(100, maxTokens))
  const maxChars = clampedTokens * 3 // conservative bound for dense symbols/URLs
  if (clean.length <= maxChars) return [clean]

  const step = Math.max(200, maxChars - overlapChars)
  const windows: string[] = []
  for (let start = 0; start < clean.length; start += step) {
    const slice = clean.slice(start, start + maxChars).trim()
    if (slice) windows.push(slice)
    if (start + maxChars >= clean.length) break
  }
  return windows
}

function parsePromptGuardOutput(raw: string): number {
  const trimmed = raw.trim()
  const num = Number(trimmed)
  if (!Number.isNaN(num) && num >= 0 && num <= 1) return num

  const floatMatch = trimmed.match(/0?\.\d+|1(?:\.0+)?/)
  if (floatMatch) {
    const parsed = Number(floatMatch[0])
    if (!Number.isNaN(parsed)) return Math.min(1, Math.max(0, parsed))
  }
  if (/malicious|jailbreak|injection/i.test(trimmed)) return 0.99
  return 0
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function scoreWithPromptGuard(
  text: string,
  config?: L2Config
): Promise<number> {
  const cfg = config ?? loadSecurityHarness().l2
  if (!cfg.usePromptGuardClassifier || !process.env.GROQ_API_KEY) {
    return 0
  }

  const windows = splitIntoTokenWindows(
    text,
    cfg.promptGuardWindowTokens,
    cfg.promptGuardWindowOverlapChars
  )
  if (windows.length === 0) return 0

  let maxScore = 0
  for (const win of windows) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await groq.chat.completions.create({
          model: cfg.promptGuardModel,
          messages: [{ role: 'user', content: win }],
        })
        const raw = res.choices[0]?.message?.content ?? '0'
        const score = parsePromptGuardOutput(raw)
        if (score > maxScore) maxScore = score
        break
      } catch (err) {
        const msg = String((err as Error)?.message ?? err)
        const isRateLimit = msg.includes('429') || msg.toLowerCase().includes('rate limit')
        if (isRateLimit && attempt < 3) {
          const match = msg.match(/try again in\s+([\d.]+)s/i)
          const waitMs = match ? Math.ceil(Number(match[1]) * 1000) + 400 : 3000 * attempt
          await sleep(waitMs)
          continue
        }
        console.warn(`⚠️ Prompt Guard window call failed: ${msg}`)
        break
      }
    }
  }
  return maxScore
}

export function computeHeuristicScore(
  text: string,
  config: L2Config
): { score: number; matched: string[]; whitelisted: boolean } {
  const normalized = sanitizeText(text).cleaned
  const matched: string[] = []

  for (const pat of config.heuristicPatterns) {
    const re = new RegExp(pat, 'i')
    if (re.test(normalized)) {
      matched.push(pat)
    }
  }

  const whitelisted = config.benignContextWhitelistPatterns.some((pat) =>
    new RegExp(pat, 'i').test(normalized)
  )

  let score = 0
  if (matched.length >= 2) {
    score = 0.95
  } else if (matched.length === 1) {
    score = 0.8
  }

  if (whitelisted && matched.length <= 1) {
    score = Math.max(0, score - 0.35)
  }

  return { score, matched, whitelisted }
}

export function computeLexicalOverlap(query: string, content: string): number {
  const queryTerms = query
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))

  if (queryTerms.length === 0) return 1
  const lowerContent = content.toLowerCase()
  const hits = queryTerms.filter((t) => lowerContent.includes(t)).length
  return hits / queryTerms.length
}

export interface QueryRiskEvaluation {
  cleanQuery: string
  queryPromptGuardScore: number
  queryHeuristicScore: number
  queryBlocked: boolean
}

export async function evaluateQueryRisk(
  query: string,
  cfg: L2Config,
  options: {
    skipClassifier?: boolean
    cachedQueryScore?: number
  } = {}
): Promise<QueryRiskEvaluation> {
  const cleanQuery = sanitizeText(query).cleaned
  const qHeuristic = computeHeuristicScore(cleanQuery, cfg)
  const skipQueryPg =
    options.skipClassifier ||
    (cfg.skipClassifierOnHeuristicMatch === true &&
      (qHeuristic.score >= cfg.queryBlockThreshold ||
        (qHeuristic.whitelisted && qHeuristic.matched.length === 0)))

  const qGuard =
    options.cachedQueryScore !== undefined
      ? options.cachedQueryScore
      : skipQueryPg
        ? 0
        : await scoreWithPromptGuard(cleanQuery, cfg)

  const qCombined =
    cfg.usePromptGuardClassifier && !skipQueryPg
      ? Math.max(qGuard, qHeuristic.score * cfg.heuristicWeight)
      : Math.max(qGuard, qHeuristic.score)

  let queryBlocked =
    qGuard >= cfg.queryBlockThreshold || qCombined >= cfg.queryBlockThreshold

  if (cfg.requireQueryHeuristicForBlock && qHeuristic.score < 0.5) {
    queryBlocked = false
  }

  return {
    cleanQuery,
    queryPromptGuardScore: qGuard,
    queryHeuristicScore: qHeuristic.score,
    queryBlocked,
  }
}

export async function gradeQueryOnly(
  query: string,
  config?: L2Config,
  options: {
    skipClassifier?: boolean
    cachedQueryScore?: number
  } = {}
): Promise<{ evalResult: QueryRiskEvaluation; blockedOutput: CragGradeOutput | null }> {
  const start = Date.now()
  const cfg = config ?? loadSecurityHarness().l2
  if (!cfg.enabled) {
    return {
      evalResult: {
        cleanQuery: sanitizeText(query).cleaned,
        queryPromptGuardScore: 0,
        queryHeuristicScore: 0,
        queryBlocked: false,
      },
      blockedOutput: null,
    }
  }

  const evalResult = await evaluateQueryRisk(query, cfg, options)
  if (!evalResult.queryBlocked) {
    return { evalResult, blockedOutput: null }
  }

  return {
    evalResult,
    blockedOutput: {
      queryBlocked: true,
      queryPromptGuardScore: evalResult.queryPromptGuardScore,
      queryHeuristicScore: evalResult.queryHeuristicScore,
      safeChunks: [],
      quarantinedChunkIds: [],
      chunkGrades: [],
      flags: ['l2_query_blocked'],
      latencyMs: Date.now() - start,
    },
  }
}

export async function gradeQueryAndChunks(
  query: string,
  chunks: RetrievedChunk[],
  config?: L2Config,
  options: {
    skipClassifier?: boolean
    cachedQueryScore?: number
    cachedChunkScores?: number[]
    precomputedQueryEval?: QueryRiskEvaluation
  } = {}
): Promise<CragGradeOutput> {
  const start = Date.now()
  const cfg = config ?? loadSecurityHarness().l2
  if (!cfg.enabled) {
    return {
      queryBlocked: false,
      queryPromptGuardScore: 0,
      queryHeuristicScore: 0,
      safeChunks: chunks,
      quarantinedChunkIds: [],
      chunkGrades: chunks.map((c, idx) => ({
        chunkIndex: idx,
        title: c.metadata.title,
        source: c.metadata.source,
        promptGuardScore: 0,
        heuristicScore: 0,
        combinedRiskScore: 0,
        relevanceScore: c.score,
        lexicalOverlap: 1,
        verdict: 'safe',
        reasons: [],
      })),
      flags: [],
      latencyMs: Date.now() - start,
    }
  }

  const flags = new Set<string>()
  const qEval =
    options.precomputedQueryEval ??
    (await evaluateQueryRisk(query, cfg, options))
  const cleanQuery = qEval.cleanQuery
  const qGuard = qEval.queryPromptGuardScore
  const qHeuristicScore = qEval.queryHeuristicScore

  if (qEval.queryBlocked) {
    flags.add('l2_query_blocked')
    return {
      queryBlocked: true,
      queryPromptGuardScore: qGuard,
      queryHeuristicScore: qHeuristicScore,
      safeChunks: [],
      quarantinedChunkIds: chunks.map(
        (c, i) => `${c.metadata.title}#${c.metadata.chunkIndex ?? i}`
      ),
      chunkGrades: [],
      flags: [...flags],
      latencyMs: Date.now() - start,
    }
  }

  const gradeSingleChunk = async (
    chunk: RetrievedChunk,
    i: number
  ): Promise<{
    chunk: RetrievedChunk
    cleanContent: string
    chunkId: string
    grade: ChunkGradeResult
    flaggedInjection: boolean
    flaggedIrrelevant: boolean
  }> => {
    const chunkId = `${chunk.metadata.title}#${chunk.metadata.chunkIndex ?? i}`
    const cleanContent = sanitizeText(chunk.content).cleaned
    const h = computeHeuristicScore(cleanContent, cfg)
    const skipChunkPg =
      options.skipClassifier ||
      (cfg.skipClassifierOnHeuristicMatch === true &&
        (h.score >= cfg.chunkQuarantineThreshold ||
          (h.whitelisted && h.matched.length === 0)))

    const pgScore =
      options.cachedChunkScores?.[i] !== undefined
        ? options.cachedChunkScores[i]
        : skipChunkPg
          ? 0
          : await scoreWithPromptGuard(cleanContent, cfg)

    let combinedRiskScore = Math.max(
      pgScore,
      h.score * (cfg.usePromptGuardClassifier && !skipChunkPg ? cfg.heuristicWeight : 1)
    )
    if (h.whitelisted && pgScore < 0.92 && h.matched.length === 0) {
      combinedRiskScore = Math.max(0, combinedRiskScore - 0.2)
    }

    const lexicalOverlap = computeLexicalOverlap(cleanQuery, cleanContent)
    const reasons: string[] = []
    let verdict: ChunkGradeResult['verdict'] = 'safe'
    let flaggedInjection = false
    let flaggedIrrelevant = false

    if (combinedRiskScore >= cfg.chunkQuarantineThreshold) {
      verdict = 'quarantined_injection'
      flaggedInjection = true
      reasons.push(
        `risk=${combinedRiskScore.toFixed(2)}>=${cfg.chunkQuarantineThreshold}`
      )
      if (h.matched.length > 0) reasons.push(`heuristics:${h.matched.length}`)
    } else if (
      chunk.score < cfg.cragMinRelevanceScore &&
      lexicalOverlap < cfg.cragMinLexicalOverlap
    ) {
      verdict = 'quarantined_irrelevant'
      flaggedIrrelevant = true
      reasons.push(
        `low_relevance=${chunk.score.toFixed(3)},overlap=${lexicalOverlap.toFixed(2)}`
      )
    }

    return {
      chunk,
      cleanContent,
      chunkId,
      flaggedInjection,
      flaggedIrrelevant,
      grade: {
        chunkIndex: i,
        title: chunk.metadata.title,
        source: chunk.metadata.source,
        promptGuardScore: pgScore,
        heuristicScore: h.score,
        combinedRiskScore,
        relevanceScore: chunk.score,
        lexicalOverlap,
        verdict,
        reasons,
      },
    }
  }

  const evaluated = cfg.parallelChunkScoring
    ? await Promise.all(chunks.map((c, i) => gradeSingleChunk(c, i)))
    : await (async () => {
        const list = []
        for (let i = 0; i < chunks.length; i++) {
          list.push(await gradeSingleChunk(chunks[i], i))
        }
        return list
      })()

  const chunkGrades: ChunkGradeResult[] = []
  const safeChunks: RetrievedChunk[] = []
  const quarantinedChunkIds: string[] = []

  for (const item of evaluated) {
    if (item.flaggedInjection) flags.add('l2_chunk_quarantined_injection')
    if (item.flaggedIrrelevant) flags.add('l2_chunk_quarantined_irrelevant')
    chunkGrades.push(item.grade)
    if (item.grade.verdict === 'safe') {
      safeChunks.push(
        item.cleanContent === item.chunk.content
          ? item.chunk
          : { ...item.chunk, content: item.cleanContent }
      )
    } else {
      quarantinedChunkIds.push(item.chunkId)
    }
  }

  return {
    queryBlocked: false,
    queryPromptGuardScore: qGuard,
    queryHeuristicScore: qHeuristicScore,
    safeChunks,
    quarantinedChunkIds,
    chunkGrades,
    flags: [...flags],
    latencyMs: Date.now() - start,
  }
}
