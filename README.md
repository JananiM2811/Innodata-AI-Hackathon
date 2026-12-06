# Innodata AI Hackathon — Track 1: Coding Task Factory (`colinhacks/zod`)

An automated **Coding Task Factory** pipeline targeting [`colinhacks/zod`](https://github.com/colinhacks/zod) at release tag `v4.5.4` (commit `e8e206fa33ac5fe7ce20a2beb12d57b1cb3df653`). It parses the repository using the TypeScript Compiler API, plans 5 substantively distinct feature-development tasks across orthogonal variation axes, emits **Harbor v0.25.x** task packages, and verifies every task through `nop` (baseline = `0.0`), `oracle` (reference = `1.0`), and mutation testing.

---

## Repository Layout

- `src/analyzer/repo-analyzer.ts` — Clean-commit verifier, git metadata extractor, and TypeScript Compiler AST scanner (`RepoAnalysis`).
- `src/planner/variation-planner.ts` — 5-axis Task Variation Engine (`auto`, `ast`, or `llm` mode via `GEMINI_API_KEY` / `OPENAI_API_KEY`) with upstream collision detection.
- `src/planner/blueprints/` — Feature synthesis blueprints across 5 distinct axes (`validation_rule`, `structural_transform`, `error_diagnostics`, `execution_recovery`, `registry_introspection`).
- `src/emitter/harbor-emitter.ts` — Generates Harbor v0.25.x task directories (`instruction.md`, `task.toml`, `environment/Dockerfile`, `solution/solve.sh` + `solution.patch`, `tests/test.sh` + `fail_to_pass.json` + `pass_to_pass.json`).
- `src/verifier/local-verifier.ts` — Automated `nop`, `oracle`, and mutation test runner producing `output/validation-report.json` and `output/VALIDATION_EVIDENCE.md`.
- `output/tasks/` — The 5 generated Harbor task packages ready for `harbor run`.
- `docs/TECHNICAL_EXPLANATION.md` — Architecture, design decisions, variation strategy, and declared tools/models.
- `.devcontainer/devcontainer.json` & `.github/workflows/harbor-validate.yml` — Zero-local-Docker cloud validation using GitHub Codespaces or GitHub Actions.

---

## Quick Start (Local)

### Prerequisites
- **Node.js** `>= 22` (`v24.18.0` verified)
- **Git** `>= 2.40`
- **pnpm** `10.12.1` (for installing `colinhacks/zod` dependencies)

### Setup & Run
```bash
# 1. Install factory dependencies & compile
npm install
npm run build

# 2. Clone target repository at clean release tag v4.5.4 (if not already present)
git clone https://github.com/colinhacks/zod.git repos/zod
git -C repos/zod checkout v4.5.4
npx --yes pnpm@10.12.1 install --dir repos/zod --frozen-lockfile

# 3. Run full automated factory (analyze -> generate 5 tasks -> nop/oracle/mutation verify)
node dist/cli.js all --repo repos/zod --out output
```

### Optional LLM Mode
Set `GEMINI_API_KEY` or `OPENAI_API_KEY` in the environment to use LLM-guided ideation and synthesis:
```bash
export GEMINI_API_KEY="your-key"
node dist/cli.js all --repo repos/zod --out output --mode llm
```

---

## Official Harbor v0.25.x Docker Validation (Local or Cloud)

### Option A: GitHub Codespaces (No Local Docker Required)
1. Push this repository to GitHub (including `output/tasks/`).
2. Click **Code -> Codespaces -> Create codespace on main**. The `.devcontainer/devcontainer.json` automatically provisions **Docker-in-Docker**, Python 3.12, Node.js, and `harbor==0.25.*`.
3. Run the Harbor validation matrix inside the Codespace terminal:
```bash
for dir in output/tasks/*; do
  name=$(basename "$dir")
  harbor run -p "$dir" -a nop -k 1 -o "harbor-logs/${name}-nop" --no-delete -y
  harbor run -p "$dir" -a oracle -k 1 -o "harbor-logs/${name}-oracle" --no-delete -y
done
```

### Option B: GitHub Actions (Automated CI)
Push to `main` or trigger **Actions -> Harbor Validation Matrix -> Run workflow** in GitHub; `.github/workflows/harbor-validate.yml` runs all `nop` and `oracle` checks and uploads `harbor-validation-logs` artifacts.

