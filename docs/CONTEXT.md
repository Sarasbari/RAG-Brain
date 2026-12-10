# docs - architecture, threat model, and plans

One job: separate stable system reference specs (factory) from slice-based execution plans.

## Inputs
- Reference (every run): [architecture.md](architecture.md)
- Reference (every run): [threat-model.md](threat-model.md)
- Reference (every run): [prd-v2-security.md](prd-v2-security.md)
- Reference (every run): [project-context.md](project-context.md)

Do NOT load: `eval/benchmarks/` caches or `src/` implementation files unless verifying a citation.

## Process
1. Keep living reference specs at `docs/` root using kebab-case filenames.
2. Keep phased implementation checklists and manifests inside `docs/plans/`:
   - [v2-implementation-guide.md](plans/v2-implementation-guide.md)
   - [v2-change-manifest.md](plans/v2-change-manifest.md)
3. When a slice finishes, update `architecture.md` and `threat-model.md` from verified code rather than duplicating specs into plans.

## Outputs
- Updated reference markdown in `docs/*.md` or slice plans in `docs/plans/*.md`.

## Check
Run `python -I _tools/links.py` from the workspace root and confirm 0 broken links.
