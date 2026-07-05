import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { execa } from 'execa';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  filterSharedFiles,
  discoverSharedFiles,
  DEFAULT_SHARED_FILE_GLOBS,
} from './sharedFiles.js';
import type { ChangedFile } from '../git/index.js';

function file(path: string): ChangedFile {
  return { path, status: 'modified' };
}

describe('filterSharedFiles', () => {
  test('matches default shareable paths', () => {
    const files = [
      file('proto/user.proto'),
      file('schema/order.avsc'),
      file('shared/thing.thrift'),
      file('common/util.ts'),
      file('contracts/order.json'),
      file('openapi.yaml'),
      file('foo.schema.json'),
    ];
    expect(filterSharedFiles(files, DEFAULT_SHARED_FILE_GLOBS)).toHaveLength(files.length);
  });

  test('does not match unrelated files', () => {
    const files = [file('README.md'), file('src/index.ts'), file('package.json')];
    expect(filterSharedFiles(files, DEFAULT_SHARED_FILE_GLOBS)).toEqual([]);
  });

  test('respects a custom glob override', () => {
    const files = [file('proto/user.proto'), file('custom/thing.ts')];
    expect(filterSharedFiles(files, ['custom/**'])).toEqual([file('custom/thing.ts')]);
  });
});

describe('discoverSharedFiles', () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await mkdtemp(join(tmpdir(), 'pit-shared-files-test-'));
    await execa('git', ['init', '-q'], { cwd: repoDir });
    await execa('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    await execa('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  });

  afterEach(async () => {
    await rm(repoDir, { recursive: true, force: true });
  });

  test('finds tracked and untracked shared files, ignores unrelated ones', async () => {
    await mkdir(join(repoDir, 'proto'), { recursive: true });
    await writeFile(join(repoDir, 'proto', 'user.proto'), 'message User {}');
    await writeFile(join(repoDir, 'README.md'), 'hello');
    await execa('git', ['add', 'proto/user.proto'], { cwd: repoDir });
    await execa('git', ['commit', '-q', '-m', 'add proto'], { cwd: repoDir });

    // Untracked shared file, never committed.
    await mkdir(join(repoDir, 'schema'), { recursive: true });
    await writeFile(join(repoDir, 'schema', 'order.avsc'), '{}');

    const found = await discoverSharedFiles(repoDir);
    expect(found.sort()).toEqual(['proto/user.proto', 'schema/order.avsc']);
  });
});
