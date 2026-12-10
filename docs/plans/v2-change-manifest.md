# RAG-Brain v2 — File Change Manifest (Keep / Modify / Add / Delete)

**Rule for Antigravity:** Reconcile this manifest against actual `git ls-files` during Step 0. Do NOT create extra files outside this list. Delete any unused/stale files only after explicit user approval.

## 1. KEEP (Do Not Refactor)
- `src/db/schema.ts`, `src/db/client.ts` (unless audit proves missing security log column)
- `src/ingestion/embedder.ts`, `src/ingestion/chunker.ts`
- `src/retrieval/search.ts`, `src/retrieval/reranker.ts`
- `src/app/api/sync/route.ts`, `src/app/api/feedback/route.ts`
- `src/lib/voyage.ts`
- `vercel.json` (`scripts/eval.py` removed as stale v1 stub)

## 2. MODIFY (Minimal, Surgical Hooks Only)
- `src/lib/groq.ts`: Update deprecated `llama-3.3-70b-versatile` to verified live Free-tier model; expose helper for `meta-llama/llama-prompt-guard-2-86m`.
- `src/lib/qdrant.ts`: Read `process.env.QDRANT_COLLECTION_NAME` with existing prod collection as default fallback.
- `src/lib/langfuse.ts`: Add `security-guard` span helper inside `rag-query` trace.
- `src/ingestion/sources/confluence.ts`: Hook L1 pre-Turndown HTML sanitizer (feature-flagged).
- `src/ingestion/sources/notion.ts` & `slack.ts`: Hook L1 Unicode/ZW sanitizer (feature-flagged).
- `src/retrieval/expander.ts`: Update Groq model ID; sanitize multi-turn `history` before rewrite.
- `src/retrieval/retriever.ts`: Pass chunk metadata (RRF rank, Cohere score) through for Explainable Retrieval; optional hook for L2 CRAG grader.
- `src/llm/prompts.ts`: Integrate L3 Contextual Compression + Nonce Spotlighting + `system_policy_addendum` when enabled.
- `src/llm/generator.ts` & `src/app/api/chat/route.ts`: Wire L2/L3/L4 pipeline + streaming output-guard transform + Langfuse security span. Preserve exact existing API contract when security flags are off.
- `src/app/page.tsx`: Mount `SecurityInspector.tsx` strictly behind `process.env.NEXT_PUBLIC_ENABLE_SECURITY_INSPECTOR === 'true'`.
- `README.md`: Append Security Architecture, Benchmark Tables (`H0 -> H'`), and Adaptive Bypass findings in final phase.

## 3. ADD (Exact New Files Allowed)
- `src/security/security-harness.json`
- `src/security/harness-loader.ts`
- `src/security/types.ts`
- `src/security/sanitizer.ts`
- `src/security/crag-grader.ts`
- `src/security/compressor.ts`
- `src/security/spotlight.ts`
- `src/security/output-guard.ts`
- `src/ingestion/sources/adversarial.ts`
- `src/components/SecurityInspector.tsx`
- `eval/fixtures/security-dataset.json`
- `scripts/ingest-adversarial.ts`
- `scripts/security-eval.ts`
- `scripts/harness-ppc.ts`
- `harness/EXPERIENCE.md`
- `harness/library/` (JSON snapshots only)
- `docs/architecture.md` (verified post-audit)
- `docs/threat-model.md` (OWASP 2026)

## 4. DELETE / CLEANUP POLICY
- During Step 0 audit, list any dead/unused files, duplicate test scripts, or leftover artifacts found in `git ls-files`.
- Propose exact `DELETE` list in Step 0 report; execute `git rm` ONLY after user replies `APPROVED`.
- Add `eval/benchmarks/*.jsonl`, `eval/benchmarks/*-cache.json`, and `.env.local` to `.gitignore` so untracked outputs don't bloat repo (keep only final summary JSON/MD).