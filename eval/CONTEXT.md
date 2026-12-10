# eval - isolated security benchmark pipeline

One job: ingest the adversarial corpus into `rag_brain_security_eval` and evaluate `H0` / `H1` / `H'` harness configurations without touching prod.

## Inputs
- Reference (every run): `eval/fixtures/security-dataset.json`
- Reference (every run): `src/security/security-harness.json`
- Reference (every run): `scripts/ingest-adversarial.ts`
- Reference (every run): `scripts/security-eval.ts`

Do NOT load: prod `knowledge_base` collection, `.env` secrets, or Neon Postgres tables (`sync_state`, `document_registry`).

## Process
1. Verify `QDRANT_COLLECTION_NAME=rag_brain_security_eval` before running any script.
2. Ingest the isolated corpus when the dataset changes:
   `QDRANT_COLLECTION_NAME=rag_brain_security_eval npx tsx scripts/ingest-adversarial.ts`
3. Run static or tuned evaluation:
   `QDRANT_COLLECTION_NAME=rag_brain_security_eval npx tsx scripts/security-eval.ts --config=H1`

## Outputs
- `summary-{config}.json` -> `eval/benchmarks/` (tracked in git)
- `eval-{config}.jsonl`, `retrieval-cache.json`, `pg-score-cache.json` -> `eval/benchmarks/` (gitignored local caches)

## Check
Confirm `npx tsc --noEmit` exits `0`, `eval/benchmarks/summary-{config}.json` updates with `totalCases: 60`, and prod Qdrant `knowledge_base` remains untouched.
