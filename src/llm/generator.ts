import { createGroq } from '@ai-sdk/groq'
import { streamText } from 'ai'
import { buildSystemPrompt, buildUserPrompt, SecurityPromptOptions } from './prompts'
import { MODELS } from '@/lib/groq'
import { RetrievedChunk, ChatMessage } from '@/types'
import { isSecurityEnabled, loadSecurityHarness } from '@/security/harness-loader'
import { sanitizeHistory } from '@/security/sanitizer'
import { generateRequestNonce } from '@/security/spotlight'

const groqProvider = createGroq({
  apiKey: process.env.GROQ_API_KEY,
})

export function generateStreamingAnswer(
  query: string,
  chunks: RetrievedChunk[],
  history: ChatMessage[],
  options: SecurityPromptOptions = {}
) {
  const harness = options.harness ?? loadSecurityHarness()
  const secEnabled = isSecurityEnabled(harness)
  const nonce =
    options.nonce ??
    (secEnabled && harness.l3.enabled ? generateRequestNonce() : undefined)
  const promptOpts: SecurityPromptOptions = { ...options, harness, nonce }

  const systemPrompt = buildSystemPrompt(promptOpts)
  const userPrompt = buildUserPrompt(query, chunks, promptOpts)

  const sanitizedHistory =
    secEnabled && harness.l1.enabled
      ? sanitizeHistory(history, harness.l1).history
      : history

  // Convert chat history to Vercel AI SDK format
  const historyMessages = sanitizedHistory.slice(-6).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.content,
  }))

  return streamText({
    model: groqProvider(MODELS.quality),
    system: systemPrompt,
    messages: [
      ...historyMessages,
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.1,      // low temp = more faithful to context
    maxOutputTokens: 1024,
  })
}