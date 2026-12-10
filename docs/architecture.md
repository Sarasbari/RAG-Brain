# RAG-Brain — Verified Architecture

## 1. Current Verified System (v1 + Slice 1 Hardening Prep)

```mermaid
flowchart TD
  subgraph Ingestion["Ingestion Pipeline"]
    S1["Notion / Confluence / Slack<br/>(src/ingestion/sources/*)"] --> CH["RecursiveCharacterTextSplitter<br/>1024 chars / 128 overlap (chunker.ts)"]
    CH --> EM["Voyage AI voyage-3-lite<br/>1024-dim (embedder.ts)"]
    EM --> QD["Qdrant Collection<br/>QDRANT_COLLECTION_NAME || knowledge_base"]
    EM --> PG["Neon Postgres<br/>sync_state & document_registry"]
  end

  subgraph Query["Online Query & Generation (/api/chat)"]
    UQ["User Query + History"] --> EX["rewriteQuery / expandQuery / HyDE<br/>Groq openai/gpt-oss-20b (expander.ts)"]
    EX --> HS["Hybrid Search: Dense + Sparse/Fallback + RRF<br/>(search.ts)"]
    QD --> HS
    HS --> RR["Cohere rerank-v3.5 Top-6<br/>(reranker.ts)"]
    RR --> PR["XML Context & Prompt Builder<br/>(prompts.ts)"]
    PR --> GEN["Vercel AI SDK streamText<br/>Groq openai/gpt-oss-120b (generator.ts)"]
    GEN --> TEE["ReadableStream.tee()"]
    TEE --> UI["Client Stream + X-Citations<br/>(src/app/page.tsx)"]
    TEE --> LF["Langfuse Trace + Neon query_log<br/>(langfuse.ts, schema.ts)"]
  end
```

## 2. Module Inventory (Verified)

| Layer | File | Responsibility | External Dependencies |
| :--- | :--- | :--- | :--- |
| LLM & Guard Models | `src/lib/groq.ts` | Shared Groq client + `MODELS` (`fast`: `openai/gpt-oss-20b`, `quality`: `openai/gpt-oss-120b`, `promptGuard`: `meta-llama/llama-prompt-guard-2-86m`) | Groq API |
| Vector Store | `src/lib/qdrant.ts` | Qdrant client + `COLLECTION_NAME` (`process.env.QDRANT_COLLECTION_NAME \|\| 'knowledge_base'`), `VECTOR_SIZE = 1024` | Qdrant Cloud |
| Embeddings | `src/lib/voyage.ts`, `src/ingestion/embedder.ts` | Query & document embeddings (`voyage-3-lite`, batch `128`) | Voyage AI |
| Sources | `src/ingestion/sources/{notion,confluence,slack}.ts` | Fetch pages/threads; Confluence converts HTML storage via `turndown` | Notion, Atlassian, Slack |
| Ingestion | `src/ingestion/{chunker,pipeline}.ts` | Chunk (`1024`/`128`), embed, upsert to Qdrant, update `sync_state` & `document_registry` | Qdrant, Neon Postgres |
| Retrieval | `src/retrieval/{retriever,expander,search,reranker}.ts` | History rewrite, 3x expansion, HyDE, dense + sparse/keyword fallback with RRF (`k=60`), Cohere `rerank-v3.5` (top-`6`) | Groq, Voyage AI, Qdrant, Cohere |
| Generation | `src/llm/{prompts,generator}.ts` | System rules + `<context>` XML blocks + `streamText` (`temperature: 0.1`, `maxOutputTokens: 1024`) | Groq via `@ai-sdk/groq` |
| API & Obs | `src/app/api/{chat,sync,feedback}/route.ts`, `src/lib/langfuse.ts` | Streaming `/api/chat` (`X-Citations`, `X-Query-Id`), Langfuse `rag-query` trace, Neon `query_log`, Cron sync | Langfuse, Neon Postgres |
| UI | `src/app/page.tsx` | Client chat interface with source filter (`notion`, `confluence`, `slack`), citations, thumbs feedback | Next.js 16 / React 19 |

## 3. Known Architectural Gaps (Targeted by v2 Slices 2–6)

1. **No ingestion or prompt-boundary sanitization yet:** Confluence HTML, Notion blocks, and Slack thread text flow directly into chunking and `<content>` tags (`src/llm/prompts.ts`).
2. **No chunk-level injection or relevance grading:** Top-6 Cohere reranked chunks enter the LLM context unguarded (`src/retrieval/retriever.ts`).
3. **Unprotected multi-turn `history` & HyDE:** Prior turns pass directly to `rewriteQuery` (`src/retrieval/expander.ts`) and `streamText` (`src/llm/generator.ts`).
4. **Unfiltered streaming output:** `streamText(...).toTextStreamResponse()` in `src/app/api/chat/route.ts` emits raw tokens without blocking Markdown image exfiltration, external links, canary leaks, or invalid `[n]` citations.
5. **UI stream parser mismatch (prod UI left untouched in v2):** `src/app/api/chat/route.ts` uses `toTextStreamResponse()` while `src/app/page.tsx` expects `0:` prefixed lines.

## 4. Planned v2 Security Overlay (Slices 3–6)

- **L1 (`src/security/sanitizer.ts`):** Pre-Turndown HTML stripping (`cheerio`), zero-width/Unicode tag removal, homoglyph normalization, multi-turn `history` sanitization.
- **L2 (`src/security/crag-grader.ts`):** Groq `meta-llama/llama-prompt-guard-2-86m` (`<=450`-token sliding window) + CRAG relevance/quarantine gate.
- **L3 (`src/security/compressor.ts`, `src/security/spotlight.ts`):** Query-relevant extractive compression + per-request 128-bit crypto nonce `<untrusted_doc_{NONCE}>` + Spotlighting datamarking.
- **L4 (`src/security/output-guard.ts`):** Streaming transform blocking Markdown image/URL exfiltration, canary leakage, and out-of-bounds `[n]` citations.
- **Offline Optimizer (`scripts/harness-ppc.ts`):** Clean-room `Harness²` Propose–Probe–Compose tuning `src/security/security-harness.json` against `rag_brain_security_eval`.
