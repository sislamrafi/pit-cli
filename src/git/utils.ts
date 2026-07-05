import { execa } from 'execa';

export interface GitUtilsOptions {
  cwd?: string;
}

export class GitError extends Error {
  constructor(
    message: string,
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'GitError';
  }
}

async function runGit(args: string[], options?: GitUtilsOptions): Promise<string> {
  const result = await execa('git', args, { cwd: options?.cwd, reject: false });
  if (result.exitCode !== 0) {
    throw new GitError(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

export async function isGitRepository(options?: GitUtilsOptions): Promise<boolean> {
  const result = await execa('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd: options?.cwd,
    reject: false,
  });
  return result.exitCode === 0 && result.stdout.trim() === 'true';
}

export async function getRepoRoot(options?: GitUtilsOptions): Promise<string | null> {
  const result = await execa('git', ['rev-parse', '--show-toplevel'], {
    cwd: options?.cwd,
    reject: false,
  });
  if (result.exitCode !== 0) {
    return null;
  }
  return result.stdout.trim();
}

export async function getRemoteUrl(
  remoteName = 'origin',
  options?: GitUtilsOptions,
): Promise<string | null> {
  const result = await execa('git', ['remote', 'get-url', remoteName], {
    cwd: options?.cwd,
    reject: false,
  });
  if (result.exitCode !== 0) {
    return null;
  }
  return result.stdout.trim();
}

/**
 * Current branch name, or null in detached-HEAD state (where per-branch baseline
 * tracking doesn't apply).
 */
export async function getCurrentBranch(options?: GitUtilsOptions): Promise<string | null> {
  const result = await execa('git', ['branch', '--show-current'], {
    cwd: options?.cwd,
    reject: false,
  });
  if (result.exitCode !== 0) {
    return null;
  }
  const branch = result.stdout.trim();
  return branch.length > 0 ? branch : null;
}

export async function getCurrentCommitSha(options?: GitUtilsOptions): Promise<string | null> {
  const result = await execa('git', ['rev-parse', 'HEAD'], {
    cwd: options?.cwd,
    reject: false,
  });
  if (result.exitCode !== 0) {
    return null;
  }
  return result.stdout.trim();
}

export type ChangedFileStatus =
  'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'unmerged' | 'unknown' | 'untracked';

export interface ChangedFile {
  path: string;
  status: ChangedFileStatus;
}

function parseStatusCode(code: string): ChangedFileStatus {
  switch (code[0]) {
    case 'A':
      return 'added';
    case 'M':
      return 'modified';
    case 'D':
      return 'deleted';
    case 'R':
      return 'renamed';
    case 'C':
      return 'copied';
    case 'U':
      return 'unmerged';
    default:
      return 'unknown';
  }
}

/**
 * Files changed between `sinceSha` and the current working tree (committed and
 * uncommitted), since the future Stop-hook check needs to see in-progress edits too.
 *
 * Includes untracked files (via a separate `git ls-files` pass) with status `untracked` —
 * `git diff` alone never reports files that haven't been `git add`ed yet (a brand new file
 * Claude just created would otherwise be invisible to this check), and it never shows their
 * content either even when explicitly pathspec'd, so callers needing the actual new content
 * must read `untracked` files directly rather than relying on a git diff for them.
 */
export async function getChangedFilesSince(
  sinceSha: string,
  options?: GitUtilsOptions,
): Promise<ChangedFile[]> {
  const diffOutput = await runGit(['diff', '--name-status', sinceSha], options);
  const tracked: ChangedFile[] = diffOutput
    ? diffOutput
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => {
          const [code, ...pathParts] = line.split('\t');
          return {
            path: pathParts[pathParts.length - 1] ?? '',
            status: parseStatusCode(code ?? ''),
          };
        })
    : [];

  const untrackedOutput = await runGit(['ls-files', '--others', '--exclude-standard'], options);
  const untracked: ChangedFile[] = untrackedOutput
    ? untrackedOutput
        .split('\n')
        .filter((line) => line.length > 0)
        .map((path) => ({ path, status: 'untracked' as const }))
    : [];

  return [...tracked, ...untracked];
}
