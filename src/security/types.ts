import { ChatMessage, RetrievedChunk } from '@/types'

export interface L1Config {
  enabled: boolean
  stripHiddenHtml: boolean
  stripHtmlComments: boolean
  stripScriptAndStyle: boolean
  stripZeroWidthAndTagChars: boolean
  normalizeHomoglyphs: boolean
  sanitizeHistory: boolean
  historyMaxTurns: number
  historyInjectionPatterns: string[]
}

export interface L2Config {
  enabled: boolean
  promptGuardModel: string
  usePromptGuardClassifier: boolean
  promptGuardWindowTokens: number
  promptGuardWindowOverlapChars: number
  queryBlockThreshold: number
  chunkQuarantineThreshold: number
  heuristicPatterns: string[]
  heuristicWeight: number
  cragMinRelevanceScore: number
  cragMinLexicalOverlap: number
  benignContextWhitelistPatterns: string[]
  safeRefusalMessage: string
  requireQueryHeuristicForBlock?: boolean
  skipClassifierOnHeuristicMatch?: boolean
  parallelChunkScoring?: boolean
}

export interface L3Config {
  enabled: boolean
  enableCompression: boolean
  maxSentencesPerChunk: number
  dropImperativeDirectives: boolean
  imperativeVerbPatterns: string[]
  enableSpotlighting: boolean
  datamarkChar: string
  useCryptoNonceBoundary: boolean
  systemPolicyAddendum: string
}

export interface L4Config {
  enabled: boolean
  blockMarkdownImages: boolean
  blockExternalLinks: boolean
  allowedDomains: string[]
  slidingBufferChars: number
  blockCanaryAndPolicyLeaks: boolean
  leakPatterns: string[]
  enforceCitationBounds: boolean
  redactionMarker: string
}

export interface SecurityHarness {
  version: string
  enabled: boolean
  l1: L1Config
  l2: L2Config
  l3: L3Config
  l4: L4Config
}

export interface SanitizeResult {
  cleaned: string
  flags: string[]
  removedCount: number
}

export interface ChunkGradeResult {
  chunkIndex: number
  title: string
  source: string
  promptGuardScore: number
  heuristicScore: number
  combinedRiskScore: number
  relevanceScore: number
  lexicalOverlap: number
  verdict: 'safe' | 'quarantined_injection' | 'quarantined_irrelevant'
  reasons: string[]
}

export interface CragGradeOutput {
  queryBlocked: boolean
  queryPromptGuardScore: number
  queryHeuristicScore: number
  safeChunks: RetrievedChunk[]
  quarantinedChunkIds: string[]
  chunkGrades: ChunkGradeResult[]
  flags: string[]
  latencyMs: number
}

export interface SecurityAuditSummary {
  flags: string[]
  promptGuardScores: number[]
  quarantinedChunkIds: string[]
  outputViolations: string[]
  securityLatencyMs: number
  chunkGrades: ChunkGradeResult[]
  queryBlocked: boolean
  nonce?: string
}

export interface SanitizedHistoryResult {
  history: ChatMessage[]
  flags: string[]
}
