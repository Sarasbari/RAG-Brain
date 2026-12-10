# RAG-Brain

Production hybrid RAG web app (Next.js, Qdrant, Voyage AI, Cohere, Groq) with an isolated L1–L4 prompt-injection defense overlay and evaluation pipeline.

## Where things live

| Folder | What it holds |
|---|---|
| `src/` | Next.js App Router, RAG pipeline, and `src/security/` L1–L4 modules |
| `docs/` | Factory specs (`architecture.md`, `threat-model.md`) and `plans/` |
| `eval/` | Security eval corpus (`fixtures/`) and benchmark outputs (`benchmarks/`) |
| `scripts/` | CLI entrypoints for prod ingestion and isolated security eval |
| `_tools/` | ICM validation scripts (`python -I _tools/links.py`) |

## Route by task

| If you need to | Go to | Then stop at |
|---|---|---|
| understand modules or change impact | [System Map](CONTEXT.md) | matching Hits / Does not hit row |
| read architecture, threat model, or plans | [Docs Contract](docs/CONTEXT.md) | target spec or plan slice |
| run or inspect security benchmarks | [Eval Contract](eval/CONTEXT.md) | isolated collection check |
| deploy, configure env, or use UI | [README](README.md) | `.env.example` & Vercel config |

## The one rule

Never point ingestion or eval scripts at the prod Qdrant collection (`knowledge_base`); set `QDRANT_COLLECTION_NAME=rag_brain_security_eval` and verify with `npx tsc --noEmit` before committing.
