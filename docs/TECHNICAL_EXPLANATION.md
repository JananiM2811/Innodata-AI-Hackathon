# Technical Explanation — Automated Coding Task Factory (Track 1)

## 1. Architecture Overview
The **Innodata Coding Task Factory** is a modular TypeScript pipeline designed to read a clean local clone of a target repository (`colinhacks/zod` at release tag `v4.5.4`, commit `e8e206fa33ac5fe7ce20a2beb12d57b1cb3df653`), analyze its AST and test suite, synthesize 5 substantively distinct feature-development tasks, emit Harbor v0.25.x-compliant task packages, and run automated dual-pass (`nop` + `oracle`) and mutation validation.

```
[Clean Git Repo @ base_commit]
        │
        ▼
[1. Repo Analyzer]  ──► TypeScript Compiler AST + Git metadata + Existing Exports & Tests
        │
        ▼
[2. Variation Planner] ──► 5 Orthogonal Variation Axes + Upstream Collision Guard
        │                    ├─ LLM Mode (GEMINI_API_KEY / OPENAI_API_KEY via env vars)
        │                    └─ AST-Grounded Deterministic Mode (offline-safe fallback)
        ▼
[3. Harbor Emitter] ──► Isolated Git Worktree Patch Gen -> Harbor v0.25.x Task Packages
        │                    (instruction.md, task.toml, environment/, solution/, tests/)
        ▼
[4. Verifier & Mutation Tester] ──► nop (reward 0.0) + oracle (reward 1.0) + Mutant Kill Rate
```

---

## 2. Design Decisions & Core Assumptions
1. **Target Repository & Commit Selection (`colinhacks/zod` @ `v4.5.4`)**:
   - Chosen commit `e8e206fa33ac5fe7ce20a2beb12d57b1cb3df653` corresponds to stable release tag `v4.5.4`, which uses `pnpm@10.12.1` and `vitest@4.1.5` natively (later commits migrated to `nub`, whereas the hackathon specification explicitly targets `pnpm install && pnpm build` and `vitest`).
   - All tasks start strictly from an unmodified working tree (`git status --porcelain` verified empty before analysis and after verification).
2. **AST-Driven Capability Indexing (`src/analyzer/repo-analyzer.ts`)**:
   - Uses the official `typescript` compiler API (`ts.createSourceFile`) rather than regex scraping to enumerate all exported functions, classes, interfaces, type aliases, and namespaces in `packages/zod/src/v4/`.
   - Verifies that candidate new export names do not collide with existing upstream exports.
3. **Hybrid Synthesis Mode (`auto` / `llm` / `ast`)**:
   - When `GEMINI_API_KEY` or `OPENAI_API_KEY` is provided in environment variables, `variation-planner.ts` queries the configured model with the structured AST capability graph and validates the returned edits against unique source anchors and upstream non-collision checks.
   - In offline or deterministic environments (`--mode ast` or when no API key is set), AST-grounded synthesis generates 5 deep, type-checked features anchored to verified symbol locations.
4. **Harbor v0.25.x Packaging & Cross-Platform Line Endings (`src/emitter/harbor-emitter.ts`)**:
   - Patches (`solution/solution.patch`) and scripts (`solution/solve.sh`, `tests/test.sh`) are normalized to LF (`\n`) so they execute cleanly inside Linux Docker containers regardless of whether the factory ran on Windows or Linux.
   - `tests/test.sh` enforces the exact Hackathon reward matrix: `0.0` if any `pass_to_pass` regression test fails, `1.0` if all `fail_to_pass` and `pass_to_pass` tests succeed, or `passed / total` for partial feature test passes, writing both `/logs/verifier/reward.txt` and `/logs/verifier/reward.json`.
5. **Dual-Pass Verification & Mutation Testing (`src/verifier/local-verifier.ts`)**:
   - Executes Vitest (with `tsc` typechecking enabled via `vitest.config.ts`) for both `nop` and `oracle` passes.
   - Runs **mutation testing** on every task by injecting deliberate defects (e.g., off-by-one boundary errors, skipped guards, reversed sort orders, dropped hooks) into the patched code and verifying that the generated `fail_to_pass` test suite kills 100% of mutants.
   - Supports isolated `git worktree` execution with directory junctions/symlinks, and gracefully falls back to transactional in-place execution with guaranteed `finally` rollback when OS sandboxes restrict symlink creation.

---

## 3. Task Variation Strategy (5 Orthogonal Axes)
Instead of rewording or renaming a single template, the factory enforces one task per distinct architectural axis:

| Task ID | Variation Axis | Subsystem Touched | Distinct Mechanism / Rule |
| --- | --- | --- | --- |
| `zod-string-slug-format` | `validation_rule` | String Format Validation (`classic/schemas.ts`) | Parameterized `z.slug()` validator with configurable separator (`-`/`_`), segment length bounds, numeric-segment policy, and `invalid_format` diagnostics |
| `zod-object-redact` | `structural_transform` | Object Combinators (`classic/schemas.ts`) | Type-safe `ZodObject.prototype.redact()` & `z.redact()` validating schema rules prior to masking own properties via static or callback replacements |
| `zod-error-path-summary` | `error_diagnostics` | Error Formatting (`core/errors.ts`, `classic/external.ts`) | `z.summarizeError()` deterministic path/code aggregation with tie-broken `topPaths`, `maxIssuesPerPath`, and root-inclusion controls |
| `zod-schema-recover-chain` | `execution_recovery` | Runtime Recovery Combinator (`classic/schemas.ts`) | `schema.recover()` / `z.recover()` ordered sync/async fallback pipeline with optional `validateWith` re-validation and `onRecover` telemetry |
| `zod-registry-manifest` | `registry_introspection` | Registries & JSON Schema (`core/registries.ts`, `core/json-schema-processors.ts`) | `$ZodRegistry.entries()` + `exportRegistryManifest()` exporting sorted metadata and JSON Schema manifests with `strictIds` collision detection |

---

## 4. Declared Tools & Models
- **Runtime & Language:** Node.js v24, TypeScript 5.7 (`tsc`, TypeScript Compiler API)
- **Target Repository & Test Runner:** `colinhacks/zod` (`v4.5.4`), `pnpm@10.12.1`, `vitest@4.1.5`
- **Container & Evaluation Harness:** Docker (`node:22-bookworm-slim`), Harbor CLI (`harbor==0.25.*`), GitHub Codespaces / GitHub Actions (`.devcontainer/`, `.github/workflows/harbor-validate.yml`)
- **Optional LLM Integration (`src/planner/llm-client.ts`):** Supports Gemini (`GEMINI_API_KEY`) or OpenAI-compatible (`OPENAI_API_KEY`) APIs via environment variables; AST-grounded synthesis mode requires zero external API calls.
- **Coding Assistant Declaration:** Factory architecture, AST analyzer, task blueprints, and verification harness developed with Google Antigravity AI coding assistant.

