/**
 * Core type definitions for the Automated Coding Task Factory (Track 1).
 */

export type VariationAxis =
  | "validation_rule"
  | "structural_transform"
  | "error_diagnostics"
  | "execution_recovery"
  | "registry_introspection";

export type SynthesisMode = "auto" | "ast" | "llm";

export interface ExportedSymbol {
  name: string;
  kind: "function" | "class" | "const" | "interface" | "type" | "namespace";
  file: string;
  line: number;
}

export interface ModuleSummary {
  relativePath: string;
  exports: ExportedSymbol[];
  lineCount: number;
}

export interface RepoAnalysis {
  repoPath: string;
  repoName: string;
  remoteUrl: string;
  baseCommit: string;
  tagOrRef: string;
  license: string;
  language: "typescript";
  packageManager: string;
  testRunner: "vitest";
  modules: ModuleSummary[];
  existingExports: string[];
  testFiles: string[];
  recentCommitSubjects: string[];
  analyzedAt: string;
}

export interface FileEdit {
  /** Path relative to repository root (POSIX slashes). */
  filePath: string;
  /** Exact anchor substring in the base commit file (must appear once). */
  anchor: string;
  /** Whether to insert after anchor, before anchor, or replace anchor. */
  position: "after" | "before" | "replace";
  /** Text to insert or replace with. */
  content: string;
}

export interface MutantSpec {
  id: string;
  description: string;
  filePath: string;
  /** Exact substring in the oracle-patched file to corrupt. */
  target: string;
  /** Replacement substring representing a deliberate implementation defect. */
  replacement: string;
}

export interface FeatureBlueprint {
  taskId: string;
  title: string;
  axis: VariationAxis;
  difficulty: "medium" | "hard";
  newExports: string[];
  targetFiles: string[];
  instructionMarkdown: string;
  edits: FileEdit[];
  testFilePath: string;
  testFileContent: string;
  regressionTestFiles: string[];
  mutants: MutantSpec[];
}

export interface VitestRunSummary {
  exitCode: number;
  passedFiles: number;
  failedFiles: number;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  typeErrors: number;
  durationMs: number;
  rawSummary: string;
}

export interface MutationCheckResult {
  mutantId: string;
  description: string;
  killed: boolean;
  failedTests: number;
  totalTests: number;
}

export interface TaskValidationResult {
  taskId: string;
  axis: VariationAxis;
  baseCommit: string;
  nop: {
    featureTests: VitestRunSummary;
    regressionTests: VitestRunSummary;
    reward: number;
    passedMatrixExpectation: boolean;
  };
  oracle: {
    featureTests: VitestRunSummary;
    regressionTests: VitestRunSummary;
    reward: number;
    passedMatrixExpectation: boolean;
  };
  mutations: {
    total: number;
    killed: number;
    killRate: number;
    results: MutationCheckResult[];
  };
}

export interface FactoryReport {
  repoName: string;
  baseCommit: string;
  tagOrRef: string;
  mode: "ast" | "llm";
  generatedAt: string;
  tasks: TaskValidationResult[];
  allPassed: boolean;
}

