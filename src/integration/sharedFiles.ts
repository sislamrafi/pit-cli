import { execa } from 'execa';
import micromatch from 'micromatch';
import type { ChangedFile } from '../git/index.js';

export const DEFAULT_SHARED_FILE_GLOBS = [
  '**/*.proto',
  '**/*.avsc',
  '**/*.thrift',
  'schema/**',
  'shared/**',
  'common/**',
  'contracts/**',
  'openapi.*',
  '**/*.schema.json',
];

export function filterSharedFiles(
  files: ChangedFile[],
  globs: string[] = DEFAULT_SHARED_FILE_GLOBS,
): ChangedFile[] {
  return files.filter((file) => micromatch.isMatch(file.path, globs));
}

/** Every shared-file path currently present in the repo (tracked + untracked), matching globs. */
export async function discoverSharedFiles(
  cwd: string,
  globs: string[] = DEFAULT_SHARED_FILE_GLOBS,
): Promise<string[]> {
  const result = await execa('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd,
    reject: false,
  });
  if (result.exitCode !== 0) {
    return [];
  }
  const allPaths = result.stdout.split('\n').filter((line) => line.length > 0);
  return micromatch(allPaths, globs);
}
