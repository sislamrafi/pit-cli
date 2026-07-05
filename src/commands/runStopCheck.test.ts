import { describe, expect, test, beforeEach, afterEach, mock } from 'bun:test';
import { execa } from 'execa';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runStopCheck, type ClaudeInvocationResult } from './runStopCheck.js';
import { readConfig, writeConfig, createDefaultConfig } from '../config/index.js';
import { getCurrentCommitSha } from '../git/index.js';

const BRANCH = 'main';

let repoDir: string;

async function git(args: string[], cwd: string): Promise<void> {
  await execa('git', args, { cwd });
}

async function commitAll(cwd: string, message: string): Promise<void> {
  await git(['add', '.'], cwd);
  await git(['commit', '-q', '-m', message], cwd);
}

beforeEach(async () => {
  repoDir = await mkdtemp(join(tmpdir(), 'pit-stop-check-test-'));
  await git(['init', '-q'], repoDir);
  await git(['config', 'user.email', 'test@example.com'], repoDir);
  await git(['config', 'user.name', 'Test'], repoDir);
  await writeFile(join(repoDir, 'README.md'), 'hello', 'utf-8');
  await commitAll(repoDir, 'initial commit');
  await git(['checkout', '-q', '-B', BRANCH], repoDir);
});

afterEach(async () => {
  await rm(repoDir, { recursive: true, force: true });
});

describe('runStopCheck', () => {
  test('first run with no baseline just records HEAD, does not invoke claude', async () => {
    await writeConfig(createDefaultConfig({ subprojectName: 'svc' }), repoDir);
    const invokeClaude = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );

    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).not.toHaveBeenCalled();
    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
  });

  test('no-ops and updates baseline when only irrelevant files changed', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    await writeFile(join(repoDir, 'README.md'), 'updated docs', 'utf-8');
    await commitAll(repoDir, 'update readme');

    const invokeClaude = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).not.toHaveBeenCalled();
    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
  });

  test('invokes claude and advances baseline when a relevant file changed', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');
    await commitAll(repoDir, 'add users route');

    const invokeClaude = mock<(prompt: string) => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).toHaveBeenCalledTimes(1);
    const [prompt] = invokeClaude.mock.calls[0] ?? [];
    expect(prompt).toContain('routes/users.ts');

    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
  });

  test('leaves baseline unchanged so the next run retries when claude invocation fails', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');
    await commitAll(repoDir, 'add users route');

    const invokeClaude = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 1, stderr: 'boom' }),
    );
    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).toHaveBeenCalledTimes(1);
    const config = await readConfig(repoDir);
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(baselineSha as string);
  });

  test('detects an uncommitted relevant change even when HEAD has not moved since last check', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    // First check: nothing changed yet, baseline gets confirmed (still same HEAD).
    const noopInvoke = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, noopInvoke);
    expect(noopInvoke).not.toHaveBeenCalled();

    // Now make an uncommitted (never git-added) change — HEAD still hasn't moved.
    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');

    const invokeClaude = mock<(prompt: string) => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).toHaveBeenCalledTimes(1);
    const [prompt] = invokeClaude.mock.calls[0] ?? [];
    expect(prompt).toContain('routes/users.ts');
    expect(prompt).toContain('export const route = "/users"');
  });

  test('does not re-invoke claude for the same unchanged uncommitted diff on the next check', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );
    await runStopCheck(repoDir, () => Promise.resolve({ exitCode: 0, stderr: '' }));

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');

    const invokeClaude = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, invokeClaude);
    expect(invokeClaude).toHaveBeenCalledTimes(1);

    // Nothing further changed (same uncommitted content, HEAD still hasn't moved) — a second
    // Stop hook run (e.g. an unrelated turn) must not re-invoke claude for the same diff.
    await runStopCheck(repoDir, invokeClaude);
    expect(invokeClaude).toHaveBeenCalledTimes(1);

    // But editing the file further produces a genuinely new diff, so it should re-invoke.
    await writeFile(
      join(repoDir, 'routes', 'users.ts'),
      'export const route = "/users"; export const other = "/other";',
      'utf-8',
    );
    await runStopCheck(repoDir, invokeClaude);
    expect(invokeClaude).toHaveBeenCalledTimes(2);
  });

  test('tracks separate baselines per branch', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    await git(['checkout', '-q', '-b', 'feature-y'], repoDir);
    // Establish feature-y's own baseline first (mirrors what a real Stop hook run would do
    // the first time this branch is checked out) so the assertion below is about branch
    // isolation, not the "no prior baseline" bootstrap case covered by other tests.
    await runStopCheck(repoDir, () => Promise.resolve({ exitCode: 0, stderr: '' }));

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(
      join(repoDir, 'routes', 'orders.ts'),
      'export const route = "/orders";',
      'utf-8',
    );
    await commitAll(repoDir, 'add orders route on feature-y');

    const invokeClaude = mock<() => Promise<ClaudeInvocationResult>>(() =>
      Promise.resolve({ exitCode: 0, stderr: '' }),
    );
    await runStopCheck(repoDir, invokeClaude);

    expect(invokeClaude).toHaveBeenCalledTimes(1);
    const config = await readConfig(repoDir);
    const featureSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch['feature-y']).toBe(featureSha as string);
    // main's baseline is untouched by feature-y's run.
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(baselineSha as string);
  });
});
