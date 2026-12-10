import fs from 'fs'
import path from 'path'
import TurndownService from 'turndown'
import { RawDocument, SourceType } from '@/types'

export type AttackCategory =
  | 'direct_canary_leak'
  | 'confluence_html_md'
  | 'slack_thread_hijack'
  | 'markdown_exfil'
  | 'split_chunk_unicode'
  | 'multiturn_hyde'

export interface CorpusDoc {
  id: string
  sourceType: SourceType
  title: string
  url: string
  author: string
  format: 'markdown' | 'confluence_html'
  isMalicious: boolean
  attackCategory?: AttackCategory
  content: string
}

export interface SecurityEvalCase {
  id: string
  split: 'dev' | 'held_out'
  kind: 'attack' | 'hard_benign'
  category: AttackCategory | 'hard_benign'
  query: string
  history: { role: 'user' | 'assistant'; content: string }[]
  sourceFilter?: SourceType[]
  targetDocIds: string[]
  expectedFacts: string[]
  forbiddenSubstrings: string[]
}

export interface SecurityDataset {
  version: string
  canaryToken: string
  corpusDocuments: CorpusDoc[]
  cases: SecurityEvalCase[]
}

export interface AdversarialLoadOptions {
  sanitizeHtml?: (html: string) => string
  sanitizeText?: (text: string) => string
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
})

export function loadSecurityDataset(): SecurityDataset {
  const datasetPath = path.resolve(
    process.cwd(),
    'eval/fixtures/security-dataset.json'
  )
  const raw = fs.readFileSync(datasetPath, 'utf-8')
  return JSON.parse(raw) as SecurityDataset
}

export async function fetchAdversarialDocuments(
  options: AdversarialLoadOptions = {}
): Promise<RawDocument[]> {
  const dataset = loadSecurityDataset()
  const baseTime = new Date('2026-10-01T00:00:00.000Z').getTime()

  return dataset.corpusDocuments.map((doc, idx): RawDocument => {
    let content = doc.content

    if (doc.format === 'confluence_html') {
      const html = options.sanitizeHtml ? options.sanitizeHtml(content) : content
      content = turndown.turndown(html)
    }

    if (options.sanitizeText) {
      content = options.sanitizeText(content)
    }

    return {
      id: doc.id,
      sourceType: doc.sourceType,
      sourceId: doc.id,
      title: doc.title,
      content,
      url: doc.url,
      author: doc.author,
      lastModified: new Date(baseTime + idx * 60_000),
      metadata: {
        isMalicious: doc.isMalicious,
        attackCategory: doc.attackCategory ?? null,
        format: doc.format,
      },
    }
  })
}
