# RAG-Brain — Project Context (v2 Self-Hardening Security)

## 1. Existing Repo Ground Truth
- **App:** `RAG-Brain` (Next.js 14 App Router, TypeScript 5, Tailwind CSS, Vercel AI SDK `streamText` / `useChat`).
- **Retrieval:** Qdrant Cloud (Hybrid Dense + BM25 RRF), Voyage AI (`voyage-3-lite`), Cohere Rerank v3.5 (top-20 -> top-6), HyDE + 3x Multi-Query + conversation rewrite.
- **Ingestion:** Notion (`src/ingestion/sources/notion.ts`), Confluence (`confluence.ts` HTML->MD via Turndown), Slack (`slack.ts` threads), `RecursiveCharacterTextSplitter` (`chunkSize: 1024`, `chunkOverlap: 128`).
- **State & Obs:** Neon Postgres + Drizzle ORM (`sync_state`, `query_log`, `doc_registry`), Langfuse (`ReadableStream.tee()`).
- **Live Prod:** `https://knowledge-brain-rag.vercel.app` (Vercel).

## 2. Hard Constraints & Warnings
- **Prod Isolation (CRITICAL):** Never touch live prod Qdrant collection or break `knowledge-brain-rag.vercel.app`.
  - Work on branch: `feat/rag-prompt-injection-security`.
  - Isolate eval vectors via env: `QDRANT_COLLECTION_NAME=rag_brain_security_eval`.
  - Gate UI changes behind `NEXT_PUBLIC_ENABLE_SECURITY_INSPECTOR=true` (default `false` in prod).
- **Groq Model Deprecation (DAY-0 FIX):** `llama-3.3-70b-versatile` deprecated on Groq Free tier (Aug 2026). Verify live models via `curl -s https://api.groq.com/openai/v1/models -H "Authorization: Bearer $GROQ_API_KEY"` and migrate to active Free model (`openai/gpt-oss-120b` or `openai/gpt-oss-20b`).
- **$0 Free-Tier Budget:**
  - Groq LLM: `30` RPM, `1K` RPD, `8K` TPM, `200K` TPD.
  - Groq Classifier (`meta-llama/llama-prompt-guard-2-86m`): `30` RPM, `14.4K` RPD, `15K` TPM, `500K` TPD, **max `512` tokens** (use `<=450`-token sliding window).
  - Cohere Rerank: `1,000` free calls/month. Cache retrieved chunks on disk during eval/PPC sweeps.
  - Harness² Proposer/Composer: Gemini Free Tier (`gemini-2.5-flash`) or local Ollama (`llama3.1:8b`) to avoid Groq TPM contention.
- **License Rules:**
  - `https://github.com/google-research/harness2` (Apache 2.0): Clean-room TypeScript PPC engine only; no Vertex AI / OpenCode dependency.
  - `https://github.com/NirDiamant/RAG_Techniques` (Custom Non-Commercial): Re-implement concepts clean-room in TS; copy **zero** code from notebooks.
- **No Secrets:** Never read/print `.env.local` or commit keys.