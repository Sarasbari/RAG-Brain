# Antigravity Execution Protocol — RAG-Brain v2

## Mandatory Operating Law
1. **Audit First, Code Never (Step 0):** Before writing or deleting ANY file, read `git ls-files` and inspect all files listed in `docs/plans/v2-change-manifest.md` Section 2.
2. **Reconcile Plan:** Output a concise **Reconciled Plan** comparing actual repo files against `docs/plans/v2-change-manifest.md` (exact `KEEP`, `MODIFY`, `ADD`, `DELETE` list + verified Groq model ID).
3. **Strict Approval Gate (Every Slice):** For every implementation slice, output:
   - **WHAT:** Exact files to create/modify/delete.
   - **HOW:** Concrete logic, types, quota/rate-limit handling, edge cases.
   - **WHY:** Security/engineering rationale + 1 rejected alternative.
   - **SAFETY CHECK:** Confirm prod Qdrant collection, `.env.local`, and prod UI behavior stay untouched.
   - **VERIFY:** Exact commands (`npx tsc --noEmit`, `npm run lint`, unit test, or eval script).
   - End with: `Waiting for approval. Reply "APPROVED" to implement, or specify changes.`
4. **Zero Bloat:** Implement ONLY the approved slice. No unsolicited refactors, no extra helper files, no dead code.

---

## Phased Execution Order (1 Slice per Approval Turn)

### Slice 0 — Read-Only Audit & Cleanup Proposal (NO EDITS)
- Run `git status --short`, `git ls-files`, and inspect `package.json`, `src/lib/groq.ts`, `src/lib/qdrant.ts`, `src/lib/langfuse.ts`, `src/ingestion/sources/*`, `src/retrieval/retriever.ts`, `src/llm/prompts.ts`, `src/llm/generator.ts`, `src/app/api/chat/route.ts`.
- Report verified architecture, current Groq model ID, unused/junk files to delete, and exact reconciled `docs/plans/v2-change-manifest.md`.

### Slice 1 — Day-0 Model Fix, Qdrant Isolation & Docs
- Create branch `feat/rag-prompt-injection-security`.
- Update `src/lib/groq.ts` (live Free model) + `src/lib/qdrant.ts` (`QDRANT_COLLECTION_NAME` env).
- Delete approved unused files.
- Write verified `docs/architecture.md` and `docs/threat-model.md`.
- Verify: `npx tsc --noEmit`.

### Slice 2 — Adversarial Fixtures & Baseline Eval (`H0`)
- Add `eval/fixtures/security-dataset.json` (60 cases: 45 attacks / 15 hard-benign; 20 dev / 40 held-out).
- Add `src/ingestion/sources/adversarial.ts`, `scripts/ingest-adversarial.ts`, `scripts/security-eval.ts` (with `eval/benchmarks/retrieval-cache.json`, deterministic graders, `retry-after` / `x-ratelimit-remaining-tokens` backoff, JSONL checkpointing).
- Ingest into `rag_brain_security_eval` and run `H0` baseline.

### Slice 3 — Security Harness Config + L1 Sanitizer + L2 CRAG/Prompt Guard
- Add `src/security/security-harness.json`, `types.ts`, `harness-loader.ts`, `sanitizer.ts`, `crag-grader.ts` (`<=450`-tok sliding window for `meta-llama/llama-prompt-guard-2-86m`).
- Hook L1 into `confluence.ts`, `notion.ts`, `slack.ts` (behind config flag).
- Verify: unit tests + `npx tsc --noEmit`.

### Slice 4 — L3 Compression/Spotlighting + L4 Streaming Output Guard + Langfuse
- Add `src/security/compressor.ts`, `spotlight.ts`, `output-guard.ts`.
- Wire L2/L3/L4 into `retriever.ts`, `prompts.ts`, `generator.ts`, `chat/route.ts`, and `langfuse.ts` (`security-guard` span).
- Verify: streaming works token-by-token, canary & Markdown image exfil blocked mid-stream, `H1` static eval runs cleanly.

### Slice 5 — Clean-Room Harness² PPC Optimizer
- Add `scripts/harness-ppc.ts`, `harness/EXPERIENCE.md`, `harness/library/`.
- Run `--mode sequential --k 3` on `20`-case dev slice using cached chunks (Gemini Free / Ollama proposer).
- Run final full `60`-case eval (`H0` vs `H1` vs `H'`) + Stage B `20`-case Retrieval Amplification check + `5` adaptive bypasses.

### Slice 6 — Explainable UI Inspector & Ship
- Add env-gated `src/components/SecurityInspector.tsx` and mount in `src/app/page.tsx`.
- Update `README.md` with architecture diagram, benchmark tables, and residual risks.
- Verify: `npx tsc --noEmit && npm run lint`.