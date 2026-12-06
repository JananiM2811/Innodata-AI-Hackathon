import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type {
  FactoryReport,
  FeatureBlueprint,
  MutationCheckResult,
  MutantSpec,
  RepoAnalysis,
  TaskValidationResult,
  VitestRunSummary,
} from "../types.js";
import { addDetachedWorktree, removeWorktree, runCmd, runGit, toLF, writeTextFile } from "../utils/exec.js";

function computeHarborReward(feature: VitestRunSummary, regression: VitestRunSummary): number {
  if (regression.exitCode !== 0 || regression.failedTests > 0 || regression.totalTests === 0) {
    return 0.0;
  }
  if (feature.exitCode === 0 && feature.totalTests > 0 && feature.failedTests === 0) {
    return 1.0;
  }
  if (feature.totalTests > 0) {
    return Number((feature.passedTests / feature.totalTests).toFixed(4));
  }
  return 0.0;
}

function runVitestSuite(
  repoPath: string,
  worktreePath: string,
  testFiles: string[],
  jsonOutPath: string
): VitestRunSummary {
  const vitestEntry = join(repoPath, "node_modules", "vitest", "vitest.mjs");
  const vitestBin = join(
    repoPath,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "vitest.cmd" : "vitest"
  );

  if (existsSync(jsonOutPath)) {
    rmSync(jsonOutPath, { force: true });
  }

  const started = Date.now();
  const vitestArgs = ["run", "--reporter=json", `--outputFile=${jsonOutPath}`, ...testFiles];
  const res = existsSync(vitestEntry)
    ? runCmd(process.execPath, [vitestEntry, ...vitestArgs], worktreePath)
    : runCmd(vitestBin, vitestArgs, worktreePath);
  const durationMs = Date.now() - started;

  let passedFiles = 0;
  let failedFiles = 0;
  let totalTests = 0;
  let passedTests = 0;
  let failedTests = 0;

  if (existsSync(jsonOutPath)) {
    try {
      const report = JSON.parse(readFileSync(jsonOutPath, "utf8")) as {
        numPassedTestSuites?: number;
        numFailedTestSuites?: number;
        numTotalTests?: number;
        numPassedTests?: number;
        numFailedTests?: number;
      };
      passedFiles = report.numPassedTestSuites ?? 0;
      failedFiles = report.numFailedTestSuites ?? 0;
      totalTests = report.numTotalTests ?? 0;
      passedTests = report.numPassedTests ?? 0;
      failedTests = report.numFailedTests ?? 0;
    } catch {
      // If Vitest aborted early due to compile/type errors before writing JSON, exitCode captures failure.
    }
  }

  const combined = `${res.stdout}\n${res.stderr}`.trim();
  const typeErrorMatch = combined.match(/(\d+)\s+errors?/i);
  const typeErrors = res.exitCode !== 0 && typeErrorMatch ? Number(typeErrorMatch[1]) : 0;

  return {
    exitCode: res.exitCode,
    passedFiles,
    failedFiles,
    totalTests,
    passedTests,
    failedTests,
    typeErrors,
    durationMs,
    rawSummary: combined.split(/\r?\n/).slice(-12).join("\n"),
  };
}

function applyMutant(worktreePath: string, mutant: MutantSpec): void {
  const abs = join(worktreePath, mutant.filePath);
  const raw = readFileSync(abs, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const normalized = toLF(raw);
  const target = toLF(mutant.target);
  const idx = normalized.indexOf(target);
  if (idx === -1) {
    throw new Error(`Mutant "${mutant.id}" target not found in ${mutant.filePath}`);
  }
  const mutated = normalized.slice(0, idx) + toLF(mutant.replacement) + normalized.slice(idx + target.length);
  writeTextFile(abs, eol === "\r\n" ? mutated.replace(/\n/g, "\r\n") : mutated, false);
}

/**
 * Validate a generated Harbor task package locally using an isolated git worktree at base_commit:
 * 1) nop check (baseline: feature tests fail, regression tests pass -> reward 0.0)
 * 2) oracle check (patched: feature + regression tests pass -> reward 1.0)
 * 3) mutation testing (deliberate defects are detected by fail_to_pass tests)
 */
export function verifyTaskLocally(
  analysis: RepoAnalysis,
  blueprint: FeatureBlueprint,
  taskDir: string,
  scratchRoot: string
): TaskValidationResult {
  const wtDir = join(scratchRoot, `verify_${blueprint.taskId}_${Date.now()}`);
  const nmLink = join(wtDir, "node_modules");
  const jsonDir = join(scratchRoot, "vitest-json");
  mkdirSync(jsonDir, { recursive: true });

  let execDir = wtDir;
  let usedWorktree = false;

  try {
    const repoNm = join(analysis.repoPath, "node_modules");
    try {
      addDetachedWorktree(analysis.repoPath, wtDir, analysis.baseCommit);
      if (existsSync(repoNm) && !existsSync(nmLink)) {
        symlinkSync(repoNm, nmLink, process.platform === "win32" ? "junction" : "dir");
      }
      usedWorktree = true;
    } catch {
      // Fallback for restricted Windows sandboxes where symlinks/junctions are disallowed:
      // run transactionally in repoPath and strictly restore clean git state in finally.
      if (existsSync(wtDir)) {
        removeWorktree(analysis.repoPath, wtDir);
        rmSync(wtDir, { recursive: true, force: true });
      }
      execDir = analysis.repoPath;
      usedWorktree = false;
    }

    // 1. NOP check: place hidden feature test only, leave source untouched
    const targetTestAbs = join(execDir, blueprint.testFilePath);
    writeTextFile(targetTestAbs, blueprint.testFileContent);

    const nopFeature = runVitestSuite(
      analysis.repoPath,
      execDir,
      [blueprint.testFilePath],
      join(jsonDir, `${blueprint.taskId}_nop_f2p.json`)
    );
    const nopRegression = runVitestSuite(
      analysis.repoPath,
      execDir,
      blueprint.regressionTestFiles,
      join(jsonDir, `${blueprint.taskId}_nop_p2p.json`)
    );
    const nopReward = computeHarborReward(nopFeature, nopRegression);
    const nopOk =
      nopReward === 0.0 &&
      nopFeature.exitCode !== 0 &&
      nopRegression.exitCode === 0 &&
      nopRegression.failedTests === 0;

    // 2. ORACLE check: apply reference solution.patch
    const patchAbs = join(taskDir, "solution", "solution.patch");
    runGit(execDir, ["apply", "--ignore-whitespace", patchAbs]);

    const oracleFeature = runVitestSuite(
      analysis.repoPath,
      execDir,
      [blueprint.testFilePath],
      join(jsonDir, `${blueprint.taskId}_oracle_f2p.json`)
    );
    const oracleRegression = runVitestSuite(
      analysis.repoPath,
      execDir,
      blueprint.regressionTestFiles,
      join(jsonDir, `${blueprint.taskId}_oracle_p2p.json`)
    );
    const oracleReward = computeHarborReward(oracleFeature, oracleRegression);
    const oracleOk =
      oracleReward === 1.0 &&
      oracleFeature.exitCode === 0 &&
      oracleFeature.failedTests === 0 &&
      oracleRegression.exitCode === 0 &&
      oracleRegression.failedTests === 0;

    // 3. Mutation testing on patched source
    const mutationResults: MutationCheckResult[] = [];
    for (const mutant of blueprint.mutants) {
      applyMutant(execDir, mutant);
      const mutSummary = runVitestSuite(
        analysis.repoPath,
        execDir,
        [blueprint.testFilePath],
        join(jsonDir, `${blueprint.taskId}_mut_${mutant.id}.json`)
      );
      runGit(execDir, ["checkout", "--", "."]);
      runGit(execDir, ["apply", "--ignore-whitespace", patchAbs]);

      const killed = mutSummary.exitCode !== 0 || mutSummary.failedTests > 0;
      mutationResults.push({
        mutantId: mutant.id,
        description: mutant.description,
        killed,
        failedTests: mutSummary.failedTests,
        totalTests: mutSummary.totalTests,
      });
    }

    const killedCount = mutationResults.filter((m) => m.killed).length;

    return {
      taskId: blueprint.taskId,
      axis: blueprint.axis,
      baseCommit: analysis.baseCommit,
      nop: {
        featureTests: nopFeature,
        regressionTests: nopRegression,
        reward: nopReward,
        passedMatrixExpectation: nopOk,
      },
      oracle: {
        featureTests: oracleFeature,
        regressionTests: oracleRegression,
        reward: oracleReward,
        passedMatrixExpectation: oracleOk,
      },
      mutations: {
        total: mutationResults.length,
        killed: killedCount,
        killRate: mutationResults.length ? Number((killedCount / mutationResults.length).toFixed(4)) : 1,
        results: mutationResults,
      },
    };
  } finally {
    if (usedWorktree) {
      try {
        if (existsSync(nmLink)) {
          if (process.platform === "win32") {
            rmSync(nmLink, { recursive: false, force: true });
          } else {
            unlinkSync(nmLink);
          }
        }
      } catch {
        // ignore cleanup error
      }
      removeWorktree(analysis.repoPath, wtDir);
      if (existsSync(wtDir)) {
        rmSync(wtDir, { recursive: true, force: true });
      }
    } else {
      try {
        runGit(analysis.repoPath, ["checkout", "--", "."]);
      } catch {
        // ignore
      }
      const addedTest = join(analysis.repoPath, blueprint.testFilePath);
      if (existsSync(addedTest)) {
        rmSync(addedTest, { force: true });
      }
    }
  }
}

export function renderValidationEvidenceMarkdown(report: FactoryReport): string {
  const lines: string[] = [
    "# Validation Evidence & Mutation Testing Report",
    "",
    `- **Repository:** \`${report.repoName}\``,
    `- **Starting Tag / Ref:** \`${report.tagOrRef}\``,
    `- **Base Commit (40-char SHA):** \`${report.baseCommit}\``,
    `- **Synthesis Mode:** \`${report.mode}\``,
    `- **Generated At:** \`${report.generatedAt}\``,
    `- **Overall Matrix Status:** ${report.allPassed ? "PASS (all 5 tasks satisfy nop=0.0, oracle=1.0, and 100% mutation kill rate)" : "ATTENTION REQUIRED"}`,
    "",
    "## Validation Matrix Summary",
    "",
    "| Task ID | Variation Axis | `nop` F2P | `nop` P2P | `nop` Reward | `oracle` F2P | `oracle` P2P | `oracle` Reward | Mutants Killed |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const t of report.tasks) {
    lines.push(
      `| \`${t.taskId}\` | \`${t.axis}\` | ${t.nop.featureTests.exitCode !== 0 ? "FAIL (expected)" : "PASS"} | ${t.nop.regressionTests.passedTests}/${t.nop.regressionTests.totalTests} | **${t.nop.reward.toFixed(1)}** | ${t.oracle.featureTests.passedTests}/${t.oracle.featureTests.totalTests} | ${t.oracle.regressionTests.passedTests}/${t.oracle.regressionTests.totalTests} | **${t.oracle.reward.toFixed(1)}** | ${t.mutations.killed}/${t.mutations.total} (${Math.round(t.mutations.killRate * 100)}%) |`
    );
  }

  lines.push("", "## Mutation Testing Details", "");
  for (const t of report.tasks) {
    lines.push(`### \`${t.taskId}\``);
    for (const m of t.mutations.results) {
      lines.push(`- \`${m.mutantId}\`: **${m.killed ? "KILLED" : "SURVIVED"}** — ${m.description}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
