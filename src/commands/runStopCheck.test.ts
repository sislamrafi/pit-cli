import { describe, expect, test, beforeEach, afterEach, mock } from 'bun:test';
import { execa } from 'execa';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runStopCheck, type PublishSharedFiles } from './runStopCheck.js';
import type { PushSharedFilesResult } from './sync.js';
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
  test('first run with no baseline just records HEAD and allows the stop', async () => {
    await writeConfig(createDefaultConfig({ subprojectName: 'svc' }), repoDir);

    const outcome = await runStopCheck(repoDir);

    expect(outcome.decision).toBe('allow');
    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
  });

  test('allows and advances baseline when only irrelevant files changed', async () => {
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

    const outcome = await runStopCheck(repoDir);

    expect(outcome.decision).toBe('allow');
    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
  });

  test('blocks with a reason describing the change when a relevant file changed', async () => {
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

    const outcome = await runStopCheck(repoDir);

    expect(outcome.decision).toBe('block');
    if (outcome.decision === 'block') {
      expect(outcome.reason).toContain('routes/users.ts');
      expect(outcome.reason).toContain('.pit/INTEGRATION.md');
    }

    const config = await readConfig(repoDir);
    const currentSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(currentSha as string);
    expect(config.last_relevant_diff_hash_by_branch[BRANCH]).toBeDefined();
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

    // First check: nothing changed yet.
    const first = await runStopCheck(repoDir);
    expect(first.decision).toBe('allow');

    // Uncommitted, never git-added change — HEAD still hasn't moved.
    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');

    const outcome = await runStopCheck(repoDir);
    expect(outcome.decision).toBe('block');
    if (outcome.decision === 'block') {
      expect(outcome.reason).toContain('routes/users.ts');
      expect(outcome.reason).toContain('export const route = "/users"');
    }
  });

  test('does not block again for the same unchanged diff on the next check', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );
    await runStopCheck(repoDir);

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');

    const first = await runStopCheck(repoDir);
    expect(first.decision).toBe('block');

    // Same pending content — the follow-up Stop (after Claude updated the doc) must not
    // block again, or the session would loop forever.
    const second = await runStopCheck(repoDir);
    expect(second.decision).toBe('allow');

    // A genuinely new edit produces a new diff hash and blocks again.
    await writeFile(
      join(repoDir, 'routes', 'users.ts'),
      'export const route = "/users"; export const other = "/other";',
      'utf-8',
    );
    const third = await runStopCheck(repoDir);
    expect(third.decision).toBe('block');
  });

  test('never blocks when stop_hook_active is set, and defers the change to the next turn', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );
    await runStopCheck(repoDir);

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');

    const duringContinuation = await runStopCheck(repoDir, { stop_hook_active: true });
    expect(duringContinuation.decision).toBe('allow');

    // The hash was NOT recorded, so a normal (non-continuation) Stop picks it up.
    const nextTurn = await runStopCheck(repoDir);
    expect(nextTurn.decision).toBe('block');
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
    // the first time this branch is checked out).
    await runStopCheck(repoDir);

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(
      join(repoDir, 'routes', 'orders.ts'),
      'export const route = "/orders";',
      'utf-8',
    );
    await commitAll(repoDir, 'add orders route on feature-y');

    const outcome = await runStopCheck(repoDir);
    expect(outcome.decision).toBe('block');

    const config = await readConfig(repoDir);
    const featureSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(config.last_processed_sha_by_branch['feature-y']).toBe(featureSha as string);
    // main's baseline is untouched by feature-y's run.
    expect(config.last_processed_sha_by_branch[BRANCH]).toBe(baselineSha as string);
  });
});

describe('runStopCheck — shared files', () => {
  function fakePublish(
    impl: PublishSharedFiles = (_cwd, _branch, _subprojectId, paths) =>
      Promise.resolve<PushSharedFilesResult>({ pushed: paths, unchanged: [], failed: [] }),
  ) {
    return mock(impl);
  }

  test('auto-pushes a changed shared file without blocking, when connected', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      {
        ...createDefaultConfig({
          subprojectName: 'svc',
          initialBranch: BRANCH,
          initialSha: baselineSha,
        }),
        project_slug: 'shop',
        subproject_id: 'sub-123',
        subproject_slug: 'svc',
      },
      repoDir,
    );

    await mkdir(join(repoDir, 'shared'), { recursive: true });
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{}', 'utf-8');

    const publish = fakePublish();
    const outcome = await runStopCheck(repoDir, {}, publish);

    expect(outcome.decision).toBe('allow');
    expect(outcome.message).toContain('Auto-pushed 1 shared file(s): shared/user.schema.json');
    expect(publish).toHaveBeenCalledTimes(1);
    const [, , subprojectId, paths] = publish.mock.calls[0] ?? [];
    expect(subprojectId).toBe('sub-123');
    expect(paths).toEqual(['shared/user.schema.json']);

    const config = await readConfig(repoDir);
    expect(config.last_shared_files_hash_by_branch[BRANCH]).toBeDefined();
  });

  test('does not re-push the same unchanged shared file content on the next check', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      {
        ...createDefaultConfig({
          subprojectName: 'svc',
          initialBranch: BRANCH,
          initialSha: baselineSha,
        }),
        project_slug: 'shop',
        subproject_id: 'sub-123',
        subproject_slug: 'svc',
      },
      repoDir,
    );

    await mkdir(join(repoDir, 'shared'), { recursive: true });
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{}', 'utf-8');

    const publish = fakePublish();
    await runStopCheck(repoDir, {}, publish);
    expect(publish).toHaveBeenCalledTimes(1);

    const again = await runStopCheck(repoDir, {}, publish);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(again.message).not.toContain('Auto-pushed');

    // Editing the file further produces new content and pushes again.
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{"id": 1}', 'utf-8');
    await runStopCheck(repoDir, {}, publish);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  test('reports a hint instead of pushing when the repo is not connected to a project', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      createDefaultConfig({
        subprojectName: 'svc',
        initialBranch: BRANCH,
        initialSha: baselineSha,
      }),
      repoDir,
    );

    await mkdir(join(repoDir, 'shared'), { recursive: true });
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{}', 'utf-8');

    const publish = fakePublish();
    const outcome = await runStopCheck(repoDir, {}, publish);

    expect(publish).not.toHaveBeenCalled();
    expect(outcome.message).toContain("isn't connected to a PIT project");
  });

  test('does not record the hash when the push fails, so it retries next time', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      {
        ...createDefaultConfig({
          subprojectName: 'svc',
          initialBranch: BRANCH,
          initialSha: baselineSha,
        }),
        project_slug: 'shop',
        subproject_id: 'sub-123',
        subproject_slug: 'svc',
      },
      repoDir,
    );

    await mkdir(join(repoDir, 'shared'), { recursive: true });
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{}', 'utf-8');

    const failing = fakePublish((_cwd, _branch, _subprojectId, paths) =>
      Promise.resolve({
        pushed: [],
        unchanged: [],
        failed: paths.map((path) => ({ path, message: 'network error' })),
      }),
    );
    const outcome = await runStopCheck(repoDir, {}, failing);
    expect(outcome.message).toContain('Failed to auto-push');

    const config = await readConfig(repoDir);
    expect(config.last_shared_files_hash_by_branch[BRANCH]).toBeUndefined();

    const succeeding = fakePublish();
    await runStopCheck(repoDir, {}, succeeding);
    expect(succeeding).toHaveBeenCalledTimes(1);
  });

  test('shared-file push happens alongside a blocked INTEGRATION.md update in the same turn', async () => {
    const baselineSha = await getCurrentCommitSha({ cwd: repoDir });
    await writeConfig(
      {
        ...createDefaultConfig({
          subprojectName: 'svc',
          initialBranch: BRANCH,
          initialSha: baselineSha,
        }),
        project_slug: 'shop',
        subproject_id: 'sub-123',
        subproject_slug: 'svc',
      },
      repoDir,
    );

    await mkdir(join(repoDir, 'routes'), { recursive: true });
    await writeFile(join(repoDir, 'routes', 'users.ts'), 'export const route = "/users";', 'utf-8');
    await mkdir(join(repoDir, 'shared'), { recursive: true });
    await writeFile(join(repoDir, 'shared', 'user.schema.json'), '{}', 'utf-8');

    const publish = fakePublish();
    const outcome = await runStopCheck(repoDir, {}, publish);

    expect(outcome.decision).toBe('block');
    expect(outcome.message).toContain('Auto-pushed 1 shared file(s)');
    expect(publish).toHaveBeenCalledTimes(1);
  });
});
