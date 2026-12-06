# Validation Evidence & Mutation Testing Report

- **Repository:** `colinhacks/zod`
- **Starting Tag / Ref:** `v4.5.4`
- **Base Commit (40-char SHA):** `e8e206fa33ac5fe7ce20a2beb12d57b1cb3df653`
- **Synthesis Mode:** `ast`
- **Generated At:** `2026-12-06T06:39:52.664Z`
- **Overall Matrix Status:** PASS (all 5 tasks satisfy nop=0.0, oracle=1.0, and 100% mutation kill rate)

## Validation Matrix Summary

| Task ID | Variation Axis | `nop` F2P | `nop` P2P | `nop` Reward | `oracle` F2P | `oracle` P2P | `oracle` Reward | Mutants Killed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `zod-string-slug-format` | `validation_rule` | FAIL (expected) | 220/220 | **0.0** | 4/4 | 220/220 | **1.0** | 3/3 (100%) |
| `zod-object-redact` | `structural_transform` | FAIL (expected) | 143/143 | **0.0** | 3/3 | 143/143 | **1.0** | 3/3 (100%) |
| `zod-error-path-summary` | `error_diagnostics` | FAIL (expected) | 77/77 | **0.0** | 3/3 | 77/77 | **1.0** | 3/3 (100%) |
| `zod-schema-recover-chain` | `execution_recovery` | FAIL (expected) | 77/77 | **0.0** | 3/3 | 77/77 | **1.0** | 3/3 (100%) |
| `zod-registry-manifest` | `registry_introspection` | FAIL (expected) | 260/260 | **0.0** | 3/3 | 260/260 | **1.0** | 3/3 (100%) |

## Mutation Testing Details

### `zod-string-slug-format`
- `slug-ignore-separator-option`: **KILLED** — Hardcode separator to '-' and ignore configured separator option
- `slug-ignore-numeric-flag`: **KILLED** — Ignore allowNumericSegments=false check
- `slug-off-by-one-segment-length`: **KILLED** — Off-by-one on maxSegmentLength boundary

### `zod-object-redact`
- `redact-materialize-absent-optional`: **KILLED** — Redact even when optional key is absent from parsed object
- `redact-ignore-false-mask`: **KILLED** — Redact keys even when mask[key] is false
- `redact-skip-unknown-key-guard`: **KILLED** — Skip throwing on unrecognized mask key

### `zod-error-path-summary`
- `summary-skip-code-dedup`: **KILLED** — Push duplicate issue codes instead of deduplicating per path
- `summary-reverse-sort`: **KILLED** — Sort topPaths ascending by count instead of descending
- `summary-ignore-include-root`: **KILLED** — Ignore includeRoot=false option

### `zod-schema-recover-chain`
- `recover-skip-validate-with`: **KILLED** — Ignore options.validateWith and accept invalid recovered values
- `recover-ignore-empty-strategies`: **KILLED** — Skip throwing when strategies list is empty
- `recover-drop-on-recover-hook`: **KILLED** — Forget to invoke onRecover hook after recovery

### `zod-registry-manifest`
- `manifest-ignore-remove`: **KILLED** — Forget to remove schema from _schemas in registry.remove()
- `manifest-skip-strict-ids-check`: **KILLED** — Skip throwing when strictIds is true and an entry lacks an id
- `manifest-skip-sorting`: **KILLED** — Skip deterministic lexicographical sorting of manifest entries
