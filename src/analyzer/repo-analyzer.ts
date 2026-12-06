import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import type { ExportedSymbol, ModuleSummary, RepoAnalysis } from "../types.js";
import { runGit } from "../utils/exec.js";

function walkFiles(dir: string, predicate: (file: string) => boolean): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;

  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git" || entry === "dist") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function hasExportModifier(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function extractExportsFromSource(filePath: string, relPath: string): { exports: ExportedSymbol[]; lineCount: number } {
  const content = readFileSync(filePath, "utf8");
  const lineCount = content.split(/\r?\n/).length;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
  const exports: ExportedSymbol[] = [];

  const getLine = (pos: number): number => sf.getLineAndCharacterOfPosition(pos).line + 1;

  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && hasExportModifier(stmt)) {
      exports.push({ name: stmt.name.text, kind: "function", file: relPath, line: getLine(stmt.getStart(sf)) });
    } else if (ts.isClassDeclaration(stmt) && stmt.name && hasExportModifier(stmt)) {
      exports.push({ name: stmt.name.text, kind: "class", file: relPath, line: getLine(stmt.getStart(sf)) });
    } else if (ts.isInterfaceDeclaration(stmt) && hasExportModifier(stmt)) {
      exports.push({ name: stmt.name.text, kind: "interface", file: relPath, line: getLine(stmt.getStart(sf)) });
    } else if (ts.isTypeAliasDeclaration(stmt) && hasExportModifier(stmt)) {
      exports.push({ name: stmt.name.text, kind: "type", file: relPath, line: getLine(stmt.getStart(sf)) });
    } else if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          exports.push({ name: decl.name.text, kind: "const", file: relPath, line: getLine(decl.getStart(sf)) });
        }
      }
    } else if (ts.isExportDeclaration(stmt) && stmt.exportClause) {
      if (ts.isNamedExports(stmt.exportClause)) {
        for (const spec of stmt.exportClause.elements) {
          exports.push({ name: spec.name.text, kind: "const", file: relPath, line: getLine(spec.getStart(sf)) });
        }
      } else if (ts.isNamespaceExport(stmt.exportClause)) {
        exports.push({
          name: stmt.exportClause.name.text,
          kind: "namespace",
          file: relPath,
          line: getLine(stmt.getStart(sf)),
        });
      }
    }
  }

  return { exports, lineCount };
}

/**
 * Inspect a clean local Git checkout of `colinhacks/zod` using the TypeScript Compiler AST
 * and Git metadata to build a RepoAnalysis capability graph.
 */
export function analyzeRepository(repoPath: string, expectedRef?: string): RepoAnalysis {
  if (!existsSync(join(repoPath, ".git"))) {
    throw new Error(`Not a git repository: ${repoPath}`);
  }

  const dirty = runGit(repoPath, ["status", "--porcelain"]);
  if (dirty.length > 0) {
    throw new Error(
      `Repository at ${repoPath} has uncommitted changes. Tasks must start from a clean commit:\n${dirty}`
    );
  }

  const baseCommit = runGit(repoPath, ["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/.test(baseCommit)) {
    throw new Error(`Expected 40-character SHA for base_commit, got: ${baseCommit}`);
  }

  let tagOrRef = expectedRef ?? "";
  if (!tagOrRef) {
    try {
      tagOrRef = runGit(repoPath, ["describe", "--tags", "--exact-match", "HEAD"]);
    } catch {
      tagOrRef = baseCommit.slice(0, 12);
    }
  }

  const remoteUrl = runGit(repoPath, ["remote", "get-url", "origin"]);
  const rootPkg = JSON.parse(readFileSync(join(repoPath, "package.json"), "utf8")) as {
    packageManager?: string;
    repository?: { url?: string };
  };
  const zodPkg = JSON.parse(readFileSync(join(repoPath, "packages/zod/package.json"), "utf8")) as {
    name?: string;
    license?: string;
  };

  const recentCommitSubjects = runGit(repoPath, ["log", "-n", "25", "--pretty=format:%s"])
    .split(/\r?\n/)
    .filter(Boolean);

  const srcRoot = join(repoPath, "packages/zod/src/v4");
  const allTsFiles = walkFiles(srcRoot, (f) => f.endsWith(".ts") && !f.endsWith(".d.ts"));

  const modules: ModuleSummary[] = [];
  const testFiles: string[] = [];
  const exportSet = new Set<string>();

  for (const absFile of allTsFiles) {
    const relPath = relative(repoPath, absFile).replace(/\\/g, "/");
    if (relPath.endsWith(".test.ts")) {
      testFiles.push(relPath);
      continue;
    }
    if (relPath.includes("/locales/")) continue;

    const { exports, lineCount } = extractExportsFromSource(absFile, relPath);
    modules.push({ relativePath: relPath, exports, lineCount });
    for (const sym of exports) {
      exportSet.add(sym.name);
    }
  }

  modules.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  testFiles.sort();

  return {
    repoPath,
    repoName: remoteUrl.includes("colinhacks/zod") ? "colinhacks/zod" : zodPkg.name ?? "unknown",
    remoteUrl,
    baseCommit,
    tagOrRef,
    license: zodPkg.license ?? "MIT",
    language: "typescript",
    packageManager: rootPkg.packageManager ?? "pnpm@10.12.1",
    testRunner: "vitest",
    modules,
    existingExports: [...exportSet].sort(),
    testFiles,
    recentCommitSubjects,
    analyzedAt: new Date().toISOString(),
  };
}

