import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { execa } from 'execa';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isGitRepository,
  getRepoRoot,
  getRemoteUrl,
  getCurrentBranch,
  getCurrentCommitSha,
  getChangedFilesSince,
  getGitIdentity,
  parseGitRemoteUrl,
} from './utils.js';

let repoDir: string;

async function git(args: string[], cwd: string): Promise<void> {
  await execa('git', args, { cwd });
}

beforeEach(async () => {
  repoDir = await mkdtemp(join(tmpdir(), 'pit-git-test-'));
  await git(['init', '-q'], repoDir);
  await git(['config', 'user.email', 'test@example.com'], repoDir);
  await git(['config', 'user.name', 'Test'], repoDir);
});

afterEach(async () => {
  await rm(repoDir, { recursive: true, force: true });
});

describe('isGitRepository', () => {
  test('returns true inside a git repo', async () => {
    expect(await isGitRepository({ cwd: repoDir })).toBe(true);
  });

  test('returns false outside a git repo', async () => {
    const nonRepoDir = await mkdtemp(join(tmpdir(), 'pit-non-git-test-'));
    try {
      expect(await isGitRepository({ cwd: nonRepoDir })).toBe(false);
    } finally {
      await rm(nonRepoDir, { recursive: true, force: true });
    }
  });
});

describe('getRepoRoot', () => {
  test('returns the repo root path', async () => {
    const root = await getRepoRoot({ cwd: repoDir });
    expect(root).not.toBeNull();
    expect(root).toContain('pit-git-test-');
  });

  test('returns null outside a repo', async () => {
    const nonRepoDir = await mkdtemp(join(tmpdir(), 'pit-non-git-test-'));
    try {
      expect(await getRepoRoot({ cwd: nonRepoDir })).toBeNull();
    } finally {
      await rm(nonRepoDir, { recursive: true, force: true });
    }
  });
});

describe('getRemoteUrl', () => {
  test('returns null when no remote is configured', async () => {
    expect(await getRemoteUrl('origin', { cwd: repoDir })).toBeNull();
  });

  test('returns the configured remote url', async () => {
    await git(['remote', 'add', 'origin', 'https://example.com/repo.git'], repoDir);
    expect(await getRemoteUrl('origin', { cwd: repoDir })).toBe('https://example.com/repo.git');
  });
});

describe('getCurrentCommitSha', () => {
  test('returns null when there are no commits', async () => {
    expect(await getCurrentCommitSha({ cwd: repoDir })).toBeNull();
  });

  test('returns the HEAD sha after a commit', async () => {
    await writeFile(join(repoDir, 'file.txt'), 'hello');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'initial'], repoDir);
    const sha = await getCurrentCommitSha({ cwd: repoDir });
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('getCurrentBranch', () => {
  test('returns the current branch name after a commit', async () => {
    await writeFile(join(repoDir, 'file.txt'), 'hello');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'initial'], repoDir);
    await git(['checkout', '-q', '-b', 'feature-x'], repoDir);
    expect(await getCurrentBranch({ cwd: repoDir })).toBe('feature-x');
  });

  test('returns null in detached HEAD state', async () => {
    await writeFile(join(repoDir, 'file.txt'), 'hello');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'initial'], repoDir);
    const sha = await getCurrentCommitSha({ cwd: repoDir });
    await git(['checkout', '-q', sha as string], repoDir);
    expect(await getCurrentBranch({ cwd: repoDir })).toBeNull();
  });
});

describe('getChangedFilesSince', () => {
  test('reports added and modified files since a given sha', async () => {
    await writeFile(join(repoDir, 'a.txt'), 'a');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'first'], repoDir);
    const firstSha = await getCurrentCommitSha({ cwd: repoDir });
    expect(firstSha).not.toBeNull();

    await writeFile(join(repoDir, 'a.txt'), 'a-modified');
    await writeFile(join(repoDir, 'b.txt'), 'b');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'second'], repoDir);

    const changed = await getChangedFilesSince(firstSha as string, { cwd: repoDir });
    const paths = changed.map((f) => f.path).sort();
    expect(paths).toEqual(['a.txt', 'b.txt']);

    const aFile = changed.find((f) => f.path === 'a.txt');
    const bFile = changed.find((f) => f.path === 'b.txt');
    expect(aFile?.status).toBe('modified');
    expect(bFile?.status).toBe('added');
  });

  test('returns an empty array when nothing changed', async () => {
    await writeFile(join(repoDir, 'a.txt'), 'a');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'first'], repoDir);
    const sha = await getCurrentCommitSha({ cwd: repoDir });

    const changed = await getChangedFilesSince(sha as string, { cwd: repoDir });
    expect(changed).toEqual([]);
  });

  test('includes untracked (never git-added) files with status "untracked"', async () => {
    await writeFile(join(repoDir, 'a.txt'), 'a');
    await git(['add', '.'], repoDir);
    await git(['commit', '-q', '-m', 'first'], repoDir);
    const sha = await getCurrentCommitSha({ cwd: repoDir });

    await writeFile(join(repoDir, 'main.py'), 'print("hello")');

    const changed = await getChangedFilesSince(sha as string, { cwd: repoDir });
    expect(changed).toEqual([{ path: 'main.py', status: 'untracked' }]);
  });
});

describe('parseGitRemoteUrl', () => {
  test('parses scp-style ssh remotes', () => {
    expect(parseGitRemoteUrl('git@github.com:me/my-repo.git')).toEqual({
      host: 'github.com',
      owner: 'me',
      repo: 'my-repo',
    });
  });

  test('parses https remotes with and without .git', () => {
    expect(parseGitRemoteUrl('https://github.com/me/my-repo.git')).toEqual({
      host: 'github.com',
      owner: 'me',
      repo: 'my-repo',
    });
    expect(parseGitRemoteUrl('https://gitlab.com/team/service')).toEqual({
      host: 'gitlab.com',
      owner: 'team',
      repo: 'service',
    });
  });

  test('parses ssh:// remotes', () => {
    expect(parseGitRemoteUrl('ssh://git@github.com/me/repo.git')).toEqual({
      host: 'github.com',
      owner: 'me',
      repo: 'repo',
    });
  });

  test('returns null for unrecognized shapes', () => {
    expect(parseGitRemoteUrl('not a url')).toBeNull();
  });
});

describe('getGitIdentity', () => {
  test('reads the repo git user config', async () => {
    const identity = await getGitIdentity({ cwd: repoDir });
    expect(identity.userName).toBe('Test');
    expect(identity.userEmail).toBe('test@example.com');
  });
});
