import { execa } from 'execa';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Command } from 'commander';
import { createAuthedClient } from '../api-client/index.js';
import { configExists, readConfig, writeConfig, type PitConfig } from '../config/index.js';
import {
  getCurrentBranch,
  getCurrentCommitSha,
  getChangedFilesSince,
  type ChangedFile,
} from '../git/index.js';
import { DEFAULT_RELEVANT_GLOBS, filterRelevantFiles } from '../integration/relevantFiles.js';
import { DEFAULT_SHARED_FILE_GLOBS, filterSharedFiles } from '../integration/sharedFiles.js';
import { pushSharedFiles, type PushSharedFilesResult } from './sync.js';

const MAX_DIFF_CHARS = 8000;

/** The subset of the Stop hook's stdin JSON payload that this check cares about. */
export interface StopHookInput {
  /** True when this Stop event is itself the end of a continuation a Stop hook forced. */
  stop_hook_active?: boolean;
}

/**
 * What run-stop-check decided, expressed in the Claude Code Stop hook contract:
 * `allow` lets the session stop normally; `block` makes the ALREADY-RUNNING Claude session
 * (CLI or VS Code extension — whichever fired the hook) continue and act on `reason`.
 * This is why no separate `claude` binary is needed: the session that just finished the
 * turn does the INTEGRATION.md update itself. Shared files never trigger `block` — pushing
 * their current content needs no LLM step, so it's always done directly against `allow`.
 */
export type StopCheckOutcome =
  { decision: 'allow'; message: string } | { decision: 'block'; reason: string; message: string };

/**
 * Builds the diff text shown to Claude, covering both tracked changes (via `git diff`, which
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

export interface SharedFileContent {
  path: string;
  content: string;
}

export function hashSharedFilesContent(files: SharedFileContent[]): string {
  const fingerprint = [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => `${f.path}:${f.content}`)
    .join('\0');
  return createHash('sha256').update(fingerprint).digest('hex');
}

function buildReason(changedPaths: string[], diff: string): string {
  return [
    `PIT: integration-relevant files changed this session: ${changedPaths.join(', ')}.`,
    '',
    'Diff of the changes:',
    '```diff',
    diff,
    '```',
    '',
    'Before stopping, update .pit/INTEGRATION.md to reflect any changes to the public API,',
    'events, auth, or required config shown above. Keep the existing document structure and',
    'only change sections that are actually affected. Do not modify any other files. If',
    'nothing about how other services integrate with this project actually changed, say so',
    'and stop without editing. If you did update the doc and this repo is connected to a PIT',
    'server (`pit status` shows a project), also run `pit push` to publish the new version.',
  ].join('\n');
}

/**
 * Pushes the current content of every given path as a new shared-file version. Defaults to
 * a real, authenticated push; tests inject a fake to avoid touching the network or this
 * machine's real ~/.pit/credentials.json.
 */
export type PublishSharedFiles = (
  cwd: string,
  branch: string,
  subprojectId: string,
  paths: string[],
) => Promise<PushSharedFilesResult>;

async function defaultPublishSharedFiles(
  cwd: string,
  branch: string,
  subprojectId: string,
  paths: string[],
): Promise<PushSharedFilesResult> {
  const client = await createAuthedClient();
  if (!client) {
    return {
      pushed: [],
      unchanged: [],
      failed: paths.map((path) => ({ path, message: 'not logged in (`pit login`)' })),
    };
  }
  return pushSharedFiles(cwd, client, subprojectId, branch, paths);
}

/**
 * Shared files (proto files, common JSON schemas, shared config) need no LLM step — their
 * current content already IS the artifact — so this pushes them directly and reports what
 * happened as plain text, never as a `block` decision. Returns '' when there's nothing to say.
 */
async function autoPushChangedSharedFiles(
  cwd: string,
  config: PitConfig,
  branch: string,
  changedFiles: ChangedFile[],
  publish: PublishSharedFiles,
): Promise<{ message: string; newHash: string | null }> {
  const globs = config.shared_file_globs ?? DEFAULT_SHARED_FILE_GLOBS;
  const changedShared = filterSharedFiles(changedFiles, globs).filter(
    (f) => f.status !== 'deleted',
  );
  if (changedShared.length === 0) {
    return { message: '', newHash: null };
  }

  const contents = await Promise.all(
    changedShared.map(async (f) => ({
      path: f.path,
      content: await readFile(join(cwd, f.path), 'utf-8').catch(() => ''),
    })),
  );
  const hash = hashSharedFilesContent(contents);
  if (hash === config.last_shared_files_hash_by_branch[branch]) {
    return { message: '', newHash: null };
  }

  if (!config.subproject_id) {
    return {
      message: ` ${changedShared.length} shared file(s) changed (${changedShared.map((f) => f.path).join(', ')}) but this repo isn't connected to a PIT project — run \`pit connect --project <slug>\` then \`pit push\`.`,
      newHash: null,
    };
  }

  const result = await publish(
    cwd,
    branch,
    config.subproject_id,
    changedShared.map((f) => f.path),
  );
  if (result.failed.length > 0) {
    const details = result.failed.map((f) => `${f.path} (${f.message})`).join(', ');
    // Don't record the hash on failure — retry on the next Stop event.
    return { message: ` Failed to auto-push shared file(s): ${details}.`, newHash: null };
  }
  if (result.pushed.length > 0) {
    return {
      message: ` Auto-pushed ${result.pushed.length} shared file(s): ${result.pushed.join(', ')}.`,
      newHash: hash,
    };
  }
  // Nothing failed, nothing new to push (server already had this content) — still record the
  // hash so we don't recompute this every turn.
  return { message: '', newHash: hash };
}

export async function runStopCheck(
  cwd: string,
  hookInput: StopHookInput = {},
  publishSharedFiles: PublishSharedFiles = defaultPublishSharedFiles,
): Promise<StopCheckOutcome> {
  if (!(await configExists(cwd))) {
    return {
      decision: 'allow',
      message: 'no .pit/config.json found, skipping (run `pit init` first).',
    };
  }

  let config = await readConfig(cwd);
  const currentSha = await getCurrentCommitSha({ cwd });
  if (!currentSha) {
    return { decision: 'allow', message: 'repo has no commits yet, skipping.' };
  }

  const currentBranch = await getCurrentBranch({ cwd });
  if (!currentBranch) {
    return {
      decision: 'allow',
      message: 'detached HEAD, skipping (no branch to track a baseline for).',
    };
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
    config = {
      ...config,
      last_processed_sha_by_branch: { ...config.last_processed_sha_by_branch, [branch]: sha },
      last_relevant_diff_hash_by_branch: nextHashes,
    };
    await writeConfig(config, cwd);
  }

  async function setSharedFilesHash(hash: string): Promise<void> {
    config = {
      ...config,
      last_shared_files_hash_by_branch: {
        ...config.last_shared_files_hash_by_branch,
        [branch]: hash,
      },
    };
    await writeConfig(config, cwd);
  }

  if (!lastProcessedSha) {
    await setBaseline(currentSha, null);
    return {
      decision: 'allow',
      message: `no prior baseline on branch "${branch}" — recorded current HEAD, nothing to check yet.`,
    };
  }

  // No `lastProcessedSha === currentSha` short-circuit here: HEAD often doesn't move between
  // Stop hook runs (a lot of real work happens as uncommitted edits across many turns), so
  // "same commit" does NOT mean "nothing to check" — it would otherwise permanently miss
  // real uncommitted changes until the next commit.
  const changedFiles = await getChangedFilesSince(lastProcessedSha, { cwd });

  const sharedFilesResult = await autoPushChangedSharedFiles(
    cwd,
    config,
    branch,
    changedFiles,
    publishSharedFiles,
  );
  if (sharedFilesResult.newHash) {
    await setSharedFilesHash(sharedFilesResult.newHash);
  }

  const globs = config.integration_relevant_globs ?? DEFAULT_RELEVANT_GLOBS;
  const relevantFiles = filterRelevantFiles(changedFiles, globs);

  if (relevantFiles.length === 0) {
    await setBaseline(currentSha, null);
    return {
      decision: 'allow',
      message: `no integration-relevant changes.${sharedFilesResult.message}`,
    };
  }

  const diff = await buildDiffText(cwd, lastProcessedSha, relevantFiles);
  const diffHash = hashRelevantDiff(relevantFiles, diff);

  if (diffHash === config.last_relevant_diff_hash_by_branch[branch]) {
    return {
      decision: 'allow',
      message: `integration-relevant changes already processed (nothing new since last check), skipping.${sharedFilesResult.message}`,
    };
  }

  if (hookInput.stop_hook_active) {
    // This Stop event is already the end of a hook-forced continuation. Blocking again here
    // could ping-pong the session forever, so let it stop; the recorded hash was not updated,
    // meaning the next normal turn's Stop hook will pick this change up.
    return {
      decision: 'allow',
      message: `new integration-relevant changes found, but a stop-hook continuation is already in progress — deferring to the next turn to avoid a loop.${sharedFilesResult.message}`,
    };
  }

  // Record the hash BEFORE blocking: when Claude finishes updating INTEGRATION.md and stops
  // again, the hook re-runs, recomputes the same hash, and allows the stop instead of blocking
  // in an infinite loop.
  await setBaseline(currentSha, diffHash);

  return {
    decision: 'block',
    message: `${relevantFiles.length} integration-relevant file(s) changed on branch "${branch}" — asking the current Claude session to update .pit/INTEGRATION.md.${sharedFilesResult.message}`,
    reason: buildReason(
      relevantFiles.map((f) => f.path),
      diff,
    ),
  };
}

async function readHookInput(): Promise<StopHookInput> {
  // Claude Code pipes the hook payload as JSON on stdin. When a human runs this command in a
  // terminal, stdin is a TTY — don't block waiting for input that will never come.
  if (process.stdin.isTTY) {
    return {};
  }
  try {
    let data = '';
    for await (const chunk of process.stdin) {
      data += String(chunk);
    }
    if (!data.trim()) {
      return {};
    }
    const parsed: unknown = JSON.parse(data);
    if (parsed !== null && typeof parsed === 'object' && 'stop_hook_active' in parsed) {
      return {
        stop_hook_active: Boolean((parsed as { stop_hook_active?: unknown }).stop_hook_active),
      };
    }
    return {};
  } catch {
    return {};
  }
}

export function registerRunStopCheckCommand(program: Command): void {
  program
    .command('run-stop-check')
    .description('Invoked by the Claude Code Stop hook — not intended to be run manually.')
    .action(async () => {
      const hookInput = await readHookInput();
      const outcome = await runStopCheck(process.cwd(), hookInput);
      console.error(`pit run-stop-check: ${outcome.message}`);
      if (outcome.decision === 'block') {
        // Stop hook contract: JSON on stdout with decision "block" makes the current Claude
        // session continue and act on `reason`. stdout must carry ONLY this JSON.
        console.log(JSON.stringify({ decision: 'block', reason: outcome.reason }));
      }
    });
}
