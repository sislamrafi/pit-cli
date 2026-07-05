import { execa } from 'execa';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Command } from 'commander';
import { configExists, readConfig, writeConfig } from '../config/index.js';
import {
  getCurrentBranch,
  getCurrentCommitSha,
  getChangedFilesSince,
  type ChangedFile,
} from '../git/index.js';
import { DEFAULT_RELEVANT_GLOBS, filterRelevantFiles } from '../integration/relevantFiles.js';

const MAX_DIFF_CHARS = 8000;

export interface ClaudeInvocationResult {
  exitCode: number;
  stderr: string;
  /** Short human-readable summary of what Claude actually did, for stderr diagnostics. */
  summary?: string;
}

export type InvokeClaude = (prompt: string, cwd: string) => Promise<ClaudeInvocationResult>;

const MAX_SUMMARY_CHARS = 500;

async function defaultInvokeClaude(prompt: string, cwd: string): Promise<ClaudeInvocationResult> {
  // --permission-mode acceptEdits: `claude -p` runs with no one present to answer a permission
  // prompt, so without this it silently declines Edit/Write and still exits 0 — this is the
  // actual mechanism, not a bug elsewhere, if INTEGRATION.md doesn't get updated.
  // --disallowedTools scopes it to file edits only, not arbitrary shell/network access.
  // --output-format json lets us surface what Claude actually did, for diagnostics.
  const result = await execa(
    'claude',
    [
      '-p',
      prompt,
      '--permission-mode',
      'acceptEdits',
      '--disallowedTools',
      'Bash,WebFetch,WebSearch',
      '--output-format',
      'json',
    ],
    { cwd, reject: false },
  );

  if (result.exitCode === undefined) {
    // execa couldn't even spawn the process — most commonly, the `claude` CLI isn't installed
    // or isn't on PATH in the environment the Stop hook runs in.
    return {
      exitCode: 1,
      stderr: `failed to run "claude" — is the Claude Code CLI installed and on PATH? (${result.shortMessage})`,
    };
  }

  let summary = result.stdout.slice(0, MAX_SUMMARY_CHARS);
  try {
    const parsed = JSON.parse(result.stdout) as { result?: string };
    if (typeof parsed.result === 'string') {
      summary = parsed.result.slice(0, MAX_SUMMARY_CHARS);
    }
  } catch {
    // Non-JSON output (unexpected CLI version/output-format) — fall back to raw stdout above.
  }

  return { exitCode: result.exitCode, stderr: result.stderr, summary };
}

/**
 * Builds the diff text sent to Claude, covering both tracked changes (via `git diff`, which
 * shows content for added/modified/deleted/renamed tracked files) and untracked new files
 * (read directly, since `git diff` never shows untracked file content even when explicitly
 * pathspec'd to them).
 */
export async function buildDiffText(
  cwd: string,
  lastProcessedSha: string,
  relevantFiles: ChangedFile[],
): Promise<string> {
  const trackedPaths = relevantFiles.filter((f) => f.status !== 'untracked').map((f) => f.path);
  let trackedDiff = '';
  if (trackedPaths.length > 0) {
    const diffResult = await execa('git', ['diff', lastProcessedSha, '--', ...trackedPaths], {
      cwd,
      reject: false,
    });
    trackedDiff = diffResult.stdout;
  }

  const untrackedFiles = relevantFiles.filter((f) => f.status === 'untracked');
  const untrackedBlocks = await Promise.all(
    untrackedFiles.map(async (f) => {
      const content = await readFile(join(cwd, f.path), 'utf-8').catch(
        () => '(unable to read file)',
      );
      return `--- New file: ${f.path} ---\n${content}`;
    }),
  );

  return [trackedDiff, ...untrackedBlocks].filter(Boolean).join('\n\n').slice(0, MAX_DIFF_CHARS);
}

export function hashRelevantDiff(relevantFiles: ChangedFile[], diffText: string): string {
  const fingerprint = relevantFiles
    .map((f) => `${f.status}:${f.path}`)
    .sort()
    .join('\n');
  return createHash('sha256').update(fingerprint).update('\0').update(diffText).digest('hex');
}

function buildPrompt(changedPaths: string[], diff: string): string {
  return [
    `The following files changed: ${changedPaths.join(', ')}.`,
    '',
    'Diff:',
    '```diff',
    diff,
    '```',
    '',
    'Update .pit/INTEGRATION.md to reflect any changes to public API, events, auth, or required config.',
    'Keep the existing structure. Only change sections that are actually affected.',
  ].join('\n');
}

export async function runStopCheck(
  cwd: string,
  invokeClaude: InvokeClaude = defaultInvokeClaude,
): Promise<void> {
  if (!(await configExists(cwd))) {
    console.error(
      'pit run-stop-check: no .pit/config.json found, skipping (run `pit init` first).',
    );
    return;
  }

  const config = await readConfig(cwd);
  const currentSha = await getCurrentCommitSha({ cwd });
  if (!currentSha) {
    console.error('pit run-stop-check: repo has no commits yet, skipping.');
    return;
  }

  const currentBranch = await getCurrentBranch({ cwd });
  if (!currentBranch) {
    console.error(
      'pit run-stop-check: detached HEAD, skipping (no branch to track a baseline for).',
    );
    return;
  }
  const branch: string = currentBranch;

  const lastProcessedSha = config.last_processed_sha_by_branch[branch];

  async function setBaseline(sha: string, relevantDiffHash: string | null): Promise<void> {
    const nextHashes = { ...config.last_relevant_diff_hash_by_branch };
    if (relevantDiffHash === null) {
      delete nextHashes[branch];
    } else {
      nextHashes[branch] = relevantDiffHash;
    }
    await writeConfig(
      {
        ...config,
        last_processed_sha_by_branch: { ...config.last_processed_sha_by_branch, [branch]: sha },
        last_relevant_diff_hash_by_branch: nextHashes,
      },
      cwd,
    );
  }

  if (!lastProcessedSha) {
    await setBaseline(currentSha, null);
    console.error(
      `pit run-stop-check: no prior baseline on branch "${branch}" — recorded current HEAD, nothing to check yet.`,
    );
    return;
  }

  // No `lastProcessedSha === currentSha` short-circuit here: HEAD often doesn't move between
  // Stop hook runs (a lot of real work happens as uncommitted edits across many turns), so
  // "same commit" does NOT mean "nothing to check" — it would otherwise permanently miss
  // real uncommitted changes until the next commit.
  const changedFiles = await getChangedFilesSince(lastProcessedSha, { cwd });
  const globs = config.integration_relevant_globs ?? DEFAULT_RELEVANT_GLOBS;
  const relevantFiles = filterRelevantFiles(changedFiles, globs);

  if (relevantFiles.length === 0) {
    await setBaseline(currentSha, null);
    console.error(
      'pit run-stop-check: no integration-relevant changes, skipping Claude invocation.',
    );
    return;
  }

  const diff = await buildDiffText(cwd, lastProcessedSha, relevantFiles);
  const diffHash = hashRelevantDiff(relevantFiles, diff);

  if (diffHash === config.last_relevant_diff_hash_by_branch[branch]) {
    console.error(
      'pit run-stop-check: integration-relevant changes already processed (nothing new since last check), skipping.',
    );
    return;
  }

  console.error(
    `pit run-stop-check: ${relevantFiles.length} integration-relevant file(s) changed on branch "${branch}", invoking Claude to update .pit/INTEGRATION.md...`,
  );

  const prompt = buildPrompt(
    relevantFiles.map((f) => f.path),
    diff,
  );

  const result = await invokeClaude(prompt, cwd);

  if (result.exitCode === 0) {
    await setBaseline(currentSha, diffHash);
    console.error(
      `pit run-stop-check: .pit/INTEGRATION.md update requested.${result.summary ? ` Claude: ${result.summary}` : ''}`,
    );
  } else {
    console.error(
      `pit run-stop-check: claude -p failed (exit ${result.exitCode}): ${result.stderr}. Will retry on next Stop event.`,
    );
  }
}

export function registerRunStopCheckCommand(program: Command): void {
  program
    .command('run-stop-check')
    .description('Invoked by the Claude Code Stop hook — not intended to be run manually.')
    .action(async () => {
      await runStopCheck(process.cwd());
    });
}
