import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { analyzeRepository } from "./analyzer/repo-analyzer.js";
import { emitHarborTaskPackage } from "./emitter/harbor-emitter.js";
import { planFeatureTasks } from "./planner/variation-planner.js";
import type { FactoryReport, FeatureBlueprint, RepoAnalysis, SynthesisMode, TaskValidationResult } from "./types.js";
import { writeTextFile } from "./utils/exec.js";
import { renderValidationEvidenceMarkdown, verifyTaskLocally } from "./verifier/local-verifier.js";

interface CliOptions {
  command: "analyze" | "generate" | "verify" | "all";
  repoPath: string;
  outDir: string;
  mode: SynthesisMode;
}

function parseArgs(argv: string[]): CliOptions {
  const commandRaw = argv[2] ?? "all";
  if (!["analyze", "generate", "verify", "all"].includes(commandRaw)) {
    throw new Error(`Unknown command "${commandRaw}". Expected one of: analyze, generate, verify, all`);
  }

  let repoPath = resolve(process.cwd(), "repos/zod");
  let outDir = resolve(process.cwd(), "output");
  let mode: SynthesisMode = "auto";

  for (let i = 3; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--repo" && argv[i + 1]) {
      repoPath = resolve(process.cwd(), argv[++i]!);
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = resolve(process.cwd(), argv[++i]!);
    } else if (arg === "--mode" && argv[i + 1]) {
      const m = argv[++i]!;
      if (m !== "auto" && m !== "ast" && m !== "llm") {
        throw new Error(`Invalid --mode "${m}". Expected auto, ast, or llm.`);
      }
      mode = m;
    }
  }

  return {
    command: commandRaw as CliOptions["command"],
    repoPath,
    outDir,
    mode,
  };
}

async function run(): Promise<void> {
  const opts = parseArgs(process.argv);
  mkdirSync(opts.outDir, { recursive: true });
  const scratchRoot = join(opts.outDir, ".scratch");
  const tasksRoot = join(opts.outDir, "tasks");

  if (opts.command === "analyze") {
    const analysis = analyzeRepository(opts.repoPath);
    writeTextFile(join(opts.outDir, "repo-analysis.json"), JSON.stringify(analysis, null, 2) + "\n");
    console.log(
      `[analyze] ${analysis.repoName} @ ${analysis.tagOrRef} (${analysis.baseCommit}): ` +
        `${analysis.modules.length} modules, ${analysis.existingExports.length} exports, ${analysis.testFiles.length} test files.`
    );
    return;
  }

  let analysis: RepoAnalysis;
  let blueprints: FeatureBlueprint[];
  let modeUsed: "ast" | "llm" = "ast";

  if (opts.command === "generate" || opts.command === "all") {
    console.log(`[1/3] Analyzing repository at ${opts.repoPath}...`);
    analysis = analyzeRepository(opts.repoPath);
    writeTextFile(join(opts.outDir, "repo-analysis.json"), JSON.stringify(analysis, null, 2) + "\n");
    console.log(
      `      Verified clean base commit ${analysis.baseCommit} (${analysis.tagOrRef}), ` +
        `${analysis.existingExports.length} existing exports, ${analysis.testFiles.length} test suites.`
    );

    console.log(`[2/3] Planning 5 distinct feature tasks (mode=${opts.mode})...`);
    const planned = await planFeatureTasks(analysis, opts.mode);
    modeUsed = planned.modeUsed;
    blueprints = planned.blueprints;
    writeTextFile(
      join(opts.outDir, "blueprints.json"),
      JSON.stringify({ modeUsed, blueprints }, null, 2) + "\n"
    );

    for (const bp of blueprints) {
      const emitted = emitHarborTaskPackage(analysis, bp, tasksRoot, scratchRoot);
      console.log(`      Emitted Harbor task: ${emitted.taskId} [${bp.axis}] -> ${emitted.taskDir}`);
    }

    if (opts.command === "generate") {
      if (existsSync(scratchRoot)) rmSync(scratchRoot, { recursive: true, force: true });
      return;
    }
  } else {
    const analysisPath = join(opts.outDir, "repo-analysis.json");
    const blueprintsPath = join(opts.outDir, "blueprints.json");
    if (!existsSync(analysisPath) || !existsSync(blueprintsPath)) {
      throw new Error(`Missing repo-analysis.json or blueprints.json in ${opts.outDir}. Run "generate" first.`);
    }
    analysis = JSON.parse(readFileSync(analysisPath, "utf8")) as RepoAnalysis;
    const bpData = JSON.parse(readFileSync(blueprintsPath, "utf8")) as {
      modeUsed: "ast" | "llm";
      blueprints: FeatureBlueprint[];
    };
    modeUsed = bpData.modeUsed;
    blueprints = bpData.blueprints;
  }

  console.log(`[3/3] Running Validation Matrix (nop + oracle + mutation testing) in isolated git worktrees...`);
  const results: TaskValidationResult[] = [];
  for (const bp of blueprints) {
    const taskDir = join(tasksRoot, bp.taskId);
    console.log(`      Verifying ${bp.taskId}...`);
    const res = verifyTaskLocally(analysis, bp, taskDir, scratchRoot);
    results.push(res);
    console.log(
      `      -> nop=${res.nop.reward.toFixed(1)} (ok=${res.nop.passedMatrixExpectation}), ` +
        `oracle=${res.oracle.reward.toFixed(1)} (ok=${res.oracle.passedMatrixExpectation}), ` +
        `mutants=${res.mutations.killed}/${res.mutations.total}`
    );
  }

  const allPassed = results.every(
    (r) =>
      r.nop.passedMatrixExpectation &&
      r.oracle.passedMatrixExpectation &&
      r.mutations.killed === r.mutations.total
  );

  const report: FactoryReport = {
    repoName: analysis.repoName,
    baseCommit: analysis.baseCommit,
    tagOrRef: analysis.tagOrRef,
    mode: modeUsed,
    generatedAt: new Date().toISOString(),
    tasks: results,
    allPassed,
  };

  writeTextFile(join(opts.outDir, "validation-report.json"), JSON.stringify(report, null, 2) + "\n");
  writeTextFile(join(opts.outDir, "VALIDATION_EVIDENCE.md"), renderValidationEvidenceMarkdown(report));

  if (existsSync(scratchRoot)) {
    rmSync(scratchRoot, { recursive: true, force: true });
  }

  if (!allPassed) {
    console.error(`[verify] Validation matrix failed for one or more tasks. See ${join(opts.outDir, "VALIDATION_EVIDENCE.md")}`);
    process.exitCode = 1;
    return;
  }

  console.log(`[done] All 5 Harbor task packages generated and verified! Report: ${join(opts.outDir, "VALIDATION_EVIDENCE.md")}`);
}

run().catch((err) => {
  console.error("[error]", err);
  process.exit(1);
});

