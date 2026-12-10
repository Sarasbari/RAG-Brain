# RAG-Brain — System Map

One-screen map of runtime subsystems, data flows, and change impact. Next.js owns `src/` layout; ICM contracts govern docs and eval outside `src/`.

## Architecture at a glance

```text
Ingest:  src/ingestion/sources/* -> chunker.ts -> embedder.ts -> Qdrant + Neon Postgres
Query:   POST /api/chat -> expander.ts -> search.ts -> reranker.ts -> [L2/L3] -> generator.ts -> [L4] -> Client + Langfuse
```

## Subsystems & ownership

| Area | Owning files | Role |
|---|---|---|
| Ingestion & Connectors | `src/ingestion/{pipeline,chunker,embedder}.ts`, `sources/*` | Fetch Notion/Confluence/Slack (or adversarial fixtures), L1 sanitize, chunk, embed |
| Retrieval & Ranking | `src/retrieval/{retriever,expander,search,reranker}.ts` | Query rewrite, 3x expansion, HyDE, Qdrant RRF, Cohere `rerank-v3.5`, L2 CRAG hook |
| Security Overlay (L1–L4) | `src/security/{sanitizer,crag-grader,compressor,spotlight,output-guard,harness-loader,types}.ts`, `security-harness.json` | Flag-gated defense stack (`ENABLE_RAG_SECURITY`) |
| LLM & API Routes | `src/llm/{prompts,generator}.ts`, `src/app/api/{chat,sync,feedback}/route.ts` | Streaming `/api/chat`, Vercel Cron `/api/sync`, feedback logging |
| Clients & State | `src/lib/{groq,qdrant,voyage,langfuse}.ts`, `src/db/{client,schema}.ts`, `src/types/index.ts` | Shared SDK clients, Neon Drizzle schema, TS contracts |

## Change-impact table (first-order)

| If you change | Hits | Does not hit |
|---|---|---|
| `src/types/index.ts` | Ingestion, retrieval, LLM, API routes, UI, `scripts/security-eval.ts` | `drizzle.config.ts`, `eval/fixtures/security-dataset.json` |
| `src/security/security-harness.json` | `harness-loader.ts`, L1–L4 guards, `/api/chat` when `ENABLE_RAG_SECURITY=true` | Prod `/api/chat` when flag is `false` |
| `src/lib/qdrant.ts` | `pipeline.ts`, `search.ts`, `scripts/ingest-adversarial.ts`, `scripts/security-eval.ts` | `src/db/schema.ts`, `src/app/page.tsx` |
| `src/db/schema.ts` | `pipeline.ts`, `/api/chat`, `/api/feedback`, `drizzle.config.ts` | `scripts/ingest-adversarial.ts` (bypasses Neon DB) |
| `eval/fixtures/security-dataset.json` | `src/ingestion/sources/adversarial.ts`, `scripts/ingest-adversarial.ts`, `scripts/security-eval.ts` | Prod Notion/Confluence/Slack connectors |

## Verification

- Type check: `npx tsc --noEmit`
- ICM link check: `python -I _tools/links.py`
