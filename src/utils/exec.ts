import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Run a command synchronously and capture exit code, stdout, and stderr without throwing on non-zero exit. */
export function runCmd(
  command: string,
  args: string[],
  cwd: string,
  env?: Record<string, string>
): CommandResult {
  const isWinCmd = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
  const res = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    shell: isWinCmd,
    maxBuffer: 32 * 1024 * 1024,
    env: env ? { ...process.env, ...env } : process.env,
  });

  return {
    exitCode: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

/** Run git and return raw stdout (preserving trailing whitespace/newlines for diffs). */
export function runGitRaw(repoPath: string, args: string[]): string {
  return execFileSync("git", ["-C", repoPath, "-c", "core.hooksPath=/nonexistent", ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** Run git and return trimmed stdout; throws if git exits non-zero. */
export function runGit(repoPath: string, args: string[]): string {
  return runGitRaw(repoPath, args).trim();
}

/** Create an isolated detached git worktree at `commit` without invoking repo hooks. */
export function addDetachedWorktree(repoPath: string, worktreePath: string, commit: string): void {
  runGit(repoPath, ["worktree", "add", "--detach", worktreePath, commit]);
}

/** Remove an isolated git worktree safely, pruning stale administrative files if needed. */
export function removeWorktree(repoPath: string, worktreePath: string): void {
  try {
    runGit(repoPath, ["worktree", "remove", "--force", worktreePath]);
  } catch {
    // Fallback cleanup if Windows holds or already removed a path
    runGit(repoPath, ["worktree", "prune"]);
  }
}

/** Normalize line endings to LF (`\n`) so patches and shell scripts work inside Linux Docker containers. */
export function toLF(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

/** Write a file ensuring parent directories exist and optionally enforcing LF line endings. */
export function writeTextFile(filePath: string, content: string, forceLF = true): void {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(filePath, forceLF ? toLF(content) : content, "utf8");
}

export function readTextFile(filePath: string): string {
  return readFileSync(filePath, "utf8");
}
