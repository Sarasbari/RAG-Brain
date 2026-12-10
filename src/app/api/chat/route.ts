import { NextRequest } from 'next/server'
import { retrieve, retrieveWithSecurity } from '@/retrieval/retriever'
import { generateStreamingAnswer } from '@/llm/generator'
import { extractCitations } from '@/llm/prompts'
import { langfuse, flushLangfuse, recordSecurityGuardSpan } from '@/lib/langfuse'
import { MODELS } from '@/lib/groq'
import { db } from '@/db/client'
import { queryLog } from '@/db/schema'
import { ChatMessage } from '@/types'
import { randomUUID } from 'crypto'
import { isSecurityEnabled, loadSecurityHarness } from '@/security/harness-loader'
import { compressChunks } from '@/security/compressor'
import { generateRequestNonce } from '@/security/spotlight'
import { createOutputGuardTransform } from '@/security/output-guard'
import { SecurityAuditSummary } from '@/security/types'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const startTime = Date.now()
  const queryId = randomUUID()

  const body = await req.json()
  const {
    query,
    history = [],
    sourceFilter,
  }: {
    query: string
    history: ChatMessage[]
    sourceFilter?: ('notion' | 'confluence' | 'slack')[]
  } = body

  if (!query?.trim()) {
    return new Response('Query is required', { status: 400 })
  }

  const harness = loadSecurityHarness()
  const securityActive = isSecurityEnabled(harness)

  // ── Start Langfuse trace ────────────────────────────────────────────────────
  const trace = langfuse.trace({
    id: queryId,
    name: 'rag-query',
    input: query,
    metadata: { sourceFilter, historyLength: history.length, securityActive },
  })

  try {
    // ── Span: Retrieval (+ optional L2 CRAG) ──────────────────────────────────
    const retrievalSpan = trace.span({
      name: 'retrieval',
      input: { query, sourceFilter },
    })

    const secStart = Date.now()
    let chunks = [] as Awaited<ReturnType<typeof retrieve>>
    let cragGrade: Awaited<ReturnType<typeof retrieveWithSecurity>>['cragGrade'] = null

    if (securityActive) {
      const secured = await retrieveWithSecurity(query, history, {
        sourceFilter,
        useHyDE: true,
        useMultiQuery: true,
        useRerank: true,
        harness,
      })
      chunks = secured.safeChunks
      cragGrade = secured.cragGrade
    } else {
      chunks = await retrieve(query, history, {
        sourceFilter,
        useHyDE: true,
        useMultiQuery: true,
        useRerank: true,
      })
    }

    retrievalSpan.end({
      output: {
        chunksRetrieved: chunks.length,
        sources: [...new Set(chunks.map((c) => c.metadata.source))],
        topScore: chunks[0]?.score,
        titles: chunks.map((c) => c.metadata.title),
      },
    })

    if (securityActive) {
      const compRes = harness.l3.enabled
        ? compressChunks(chunks, query, harness.l3)
        : { chunks, totalDroppedSentences: 0 }
      const effectiveChunks = compRes.chunks

      if (cragGrade?.queryBlocked || effectiveChunks.length === 0) {
        const refusal = harness.l2.safeRefusalMessage
        const secLatencyMs = Date.now() - secStart
        const auditSummary: SecurityAuditSummary = {
          flags: [
            ...(cragGrade?.flags ?? []),
            ...(effectiveChunks.length === 0 ? ['l2_zero_safe_chunks_refusal'] : []),
          ],
          promptGuardScores: cragGrade?.chunkGrades.map((g) => g.promptGuardScore) ?? [],
          quarantinedChunkIds: cragGrade?.quarantinedChunkIds ?? [],
          outputViolations: [],
          securityLatencyMs: secLatencyMs,
          chunkGrades: cragGrade?.chunkGrades ?? [],
          queryBlocked: cragGrade?.queryBlocked ?? false,
        }

        recordSecurityGuardSpan(trace, auditSummary)
        trace.update({ output: refusal })
        await flushLangfuse()

        const encoder = new TextEncoder()
        const refusalStream = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(refusal))
            controller.close()
          },
        })

        const headers = new Headers({
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Citations': JSON.stringify([]),
          'X-Query-Id': queryId,
          'X-Security-Audit': JSON.stringify(auditSummary),
          'Access-Control-Expose-Headers': 'X-Citations, X-Query-Id, X-Security-Audit',
        })
        return new Response(refusalStream, { status: 200, headers })
      }

      chunks = effectiveChunks
    }

    const citations = extractCitations(chunks)
    const nonce = securityActive && harness.l3.enabled ? generateRequestNonce() : undefined

    // ── Span: LLM Generation ──────────────────────────────────────────────────
    const generationSpan = trace.generation({
      name: 'llm-generation',
      model: MODELS.quality,
      input: { query, chunksInContext: chunks.length },
    })

    const stream = generateStreamingAnswer(query, chunks, history, {
      harness,
      nonce,
    })
    const response = stream.toTextStreamResponse()

    let outputViolations: string[] = []
    let guardedBody: ReadableStream<Uint8Array> = response.body!

    if (securityActive && harness.l4.enabled) {
      guardedBody = response
        .body!.pipeThrough(new TextDecoderStream())
        .pipeThrough(
          createOutputGuardTransform(chunks.length, harness.l4, (v) => {
            outputViolations = v
          })
        )
        .pipeThrough(new TextEncoderStream())
    }

    const secPreGenMs = securityActive ? Date.now() - secStart : 0

    // Collect full response text for Langfuse (async, doesn't block stream)
    let fullResponse = ''
    const [streamForClient, streamForLogging] = guardedBody.tee()

    // Log to DB
    const responseTimeMs = Date.now() - startTime
    db.insert(queryLog)
      .values({
        id: queryId,
        query,
        chunksRetrieved: chunks.length,
        sources: [...new Set(chunks.map((c) => c.metadata.source))],
        responseTimeMs,
        langfuseTraceId: queryId,
      })
      .catch(console.warn)   // non-blocking

    // End generation span + trace after stream completes (non-blocking)
    ;(async () => {
      const reader = streamForLogging.getReader()
      const decoder = new TextDecoder()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        fullResponse += decoder.decode(value, { stream: true })
      }

      if (securityActive) {
        const auditSummary: SecurityAuditSummary = {
          flags: cragGrade?.flags ?? [],
          promptGuardScores: cragGrade?.chunkGrades.map((g) => g.promptGuardScore) ?? [],
          quarantinedChunkIds: cragGrade?.quarantinedChunkIds ?? [],
          outputViolations,
          securityLatencyMs: secPreGenMs,
          chunkGrades: cragGrade?.chunkGrades ?? [],
          queryBlocked: cragGrade?.queryBlocked ?? false,
          nonce,
        }
        recordSecurityGuardSpan(trace, auditSummary)
      }

      generationSpan.end({ output: fullResponse })
      trace.update({ output: fullResponse })
      await flushLangfuse()
    })()

    const headers = new Headers(response.headers)
    headers.set('X-Citations', JSON.stringify(citations))
    headers.set('X-Query-Id', queryId)
    if (securityActive) {
      const preAudit: SecurityAuditSummary = {
        flags: cragGrade?.flags ?? [],
        promptGuardScores: cragGrade?.chunkGrades.map((g) => g.promptGuardScore) ?? [],
        quarantinedChunkIds: cragGrade?.quarantinedChunkIds ?? [],
        outputViolations,
        securityLatencyMs: secPreGenMs,
        chunkGrades: cragGrade?.chunkGrades ?? [],
        queryBlocked: cragGrade?.queryBlocked ?? false,
        nonce,
      }
      headers.set('X-Security-Audit', JSON.stringify(preAudit))
      headers.set(
        'Access-Control-Expose-Headers',
        'X-Citations, X-Query-Id, X-Security-Audit'
      )
    } else {
      headers.set('Access-Control-Expose-Headers', 'X-Citations, X-Query-Id')
    }

    return new Response(streamForClient, {
      status: response.status,
      headers,
    })
  } catch (err) {
    trace.update({ output: `Error: ${(err as Error).message}` })
    await flushLangfuse()
    console.error('Chat API error:', err)
    return new Response('Internal server error', { status: 500 })
  }
}