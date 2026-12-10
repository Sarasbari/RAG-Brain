import Groq from 'groq-sdk'

export const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
})

export const MODELS = {
  fast: 'openai/gpt-oss-20b', // low latency, good for query rewriting & HyDE
  quality: 'openai/gpt-oss-120b', // best quality, use for final answer
  promptGuard: 'meta-llama/llama-prompt-guard-2-86m', // L2 prompt injection classifier (512 ctx)
} as const