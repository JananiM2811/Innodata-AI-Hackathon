import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FeatureBlueprint, RepoAnalysis, SynthesisMode, VariationAxis } from "../types.js";
import { detectLLMConfig, requestStructuredJSON } from "./llm-client.js";
import { buildSlugTaskBlueprint } from "./blueprints/task1-slug.js";
import { buildRedactTaskBlueprint } from "./blueprints/task2-redact.js";
import { buildErrorSummaryTaskBlueprint } from "./blueprints/task3-error-summary.js";
import { buildRecoverTaskBlueprint } from "./blueprints/task4-recover.js";
import { buildRegistryManifestTaskBlueprint } from "./blueprints/task5-registry-manifest.js";

const REQUIRED_AXES: VariationAxis[] = [
  "validation_rule",
  "structural_transform",
  "error_diagnostics",
  "execution_recovery",
  "registry_introspection",
];

function validateBlueprintAgainstRepo(bp: FeatureBlueprint, analysis: RepoAnalysis): string[] {
  const errors: string[] = [];
  const existingSet = new Set(analysis.existingExports);

  for (const sym of bp.newExports) {
    if (existingSet.has(sym)) {
      errors.push(`[${bp.taskId}] Upstream collision: export "${sym}" already exists in repository.`);
    }
  }

  for (const edit of bp.edits) {
    const abs = join(analysis.repoPath, edit.filePath);
    if (!existsSync(abs)) {
      errors.push(`[${bp.taskId}] Target file not found: ${edit.filePath}`);
      continue;
    }
    const raw = readFileSync(abs, "utf8").replace(/\r\n/g, "\n");
    const anchor = edit.anchor.replace(/\r\n/g, "\n");
    const firstIdx = raw.indexOf(anchor);
    if (firstIdx === -1) {
      errors.push(`[${bp.taskId}] Anchor not found in ${edit.filePath}: ${anchor.slice(0, 60)}...`);
    } else if (raw.indexOf(anchor, firstIdx + 1) !== -1) {
      errors.push(`[${bp.taskId}] Anchor is not unique in ${edit.filePath}: ${anchor.slice(0, 60)}...`);
    }
  }

  if (bp.regressionTestFiles.length === 0) {
    errors.push(`[${bp.taskId}] At least one regression test file is required for pass_to_pass.`);
  }

  return errors;
}

function buildASTBlueprints(analysis: RepoAnalysis): FeatureBlueprint[] {
  return [
    buildSlugTaskBlueprint(analysis),
    buildRedactTaskBlueprint(analysis),
    buildErrorSummaryTaskBlueprint(analysis),
    buildRecoverTaskBlueprint(analysis),
    buildRegistryManifestTaskBlueprint(analysis),
  ];
}

async function generateWithLLM(analysis: RepoAnalysis): Promise<FeatureBlueprint[]> {
  const llm = detectLLMConfig();
  if (!llm) {
    throw new Error("LLM mode requested, but neither GEMINI_API_KEY nor OPENAI_API_KEY is set.");
  }

  const compactModules = analysis.modules
    .filter((m) => m.exports.length > 0)
    .slice(0, 25)
    .map((m) => ({
      file: m.relativePath,
      exports: m.exports.slice(0, 20).map((e) => `${e.kind} ${e.name}`),
    }));

  const systemPrompt = `You are a senior benchmark architect designing 5 substantively distinct feature-development coding tasks for colinhacks/zod (TypeScript, Vitest).
Each task must belong to a distinct variation axis: ${REQUIRED_AXES.join(", ")}.
Return strict JSON matching { "tasks": FeatureBlueprint[] } where each task has exact unique anchor substrings in the repo, clean reference edits, Vitest runtime + typecheck tests, regressionTestFiles from the repo's existing test list, and at least 2 realistic MutantSpec entries.
Never propose bug fixes or exports that already exist.`;

  const userPrompt = JSON.stringify({
    repoName: analysis.repoName,
    baseCommit: analysis.baseCommit,
    tagOrRef: analysis.tagOrRef,
    existingExportsCount: analysis.existingExports.length,
    sampleExistingExports: analysis.existingExports.slice(0, 120),
    modules: compactModules,
    availableTestFiles: analysis.testFiles.slice(0, 60),
    requiredAxes: REQUIRED_AXES,
  });

  const payload = await requestStructuredJSON<{ tasks: FeatureBlueprint[] }>(llm, systemPrompt, userPrompt);
  if (!Array.isArray(payload.tasks) || payload.tasks.length !== 5) {
    throw new Error(`Expected 5 tasks from LLM, got ${payload.tasks?.length ?? 0}`);
  }
  return payload.tasks;
}

export async function planFeatureTasks(
  analysis: RepoAnalysis,
  requestedMode: SynthesisMode = "auto"
): Promise<{ modeUsed: "ast" | "llm"; blueprints: FeatureBlueprint[] }> {
  const llmConfig = detectLLMConfig();
  let modeUsed: "ast" | "llm" = "ast";
  let blueprints: FeatureBlueprint[];

  if (requestedMode === "llm" || (requestedMode === "auto" && llmConfig !== null)) {
    try {
      const candidate = await generateWithLLM(analysis);
      const allErrors = candidate.flatMap((bp) => validateBlueprintAgainstRepo(bp, analysis));
      const distinctAxes = new Set(candidate.map((c) => c.axis));
      if (allErrors.length === 0 && distinctAxes.size === 5) {
        modeUsed = "llm";
        blueprints = candidate;
      } else {
        console.warn(
          `[planner] LLM output failed structural validation (${allErrors.length} issues); falling back to AST synthesizer.`
        );
        blueprints = buildASTBlueprints(analysis);
      }
    } catch (err) {
      if (requestedMode === "llm") throw err;
      console.warn(`[planner] LLM synthesis unavailable (${(err as Error).message}); using AST synthesizer.`);
      blueprints = buildASTBlueprints(analysis);
    }
  } else {
    blueprints = buildASTBlueprints(analysis);
  }

  const validationErrors = blueprints.flatMap((bp) => validateBlueprintAgainstRepo(bp, analysis));
  if (validationErrors.length > 0) {
    throw new Error(`Blueprint validation failed:\n${validationErrors.join("\n")}`);
  }

  const axes = new Set(blueprints.map((b) => b.axis));
  if (axes.size !== 5) {
    throw new Error(`Expected 5 distinct variation axes, got ${axes.size}`);
  }

  return { modeUsed, blueprints };
}
