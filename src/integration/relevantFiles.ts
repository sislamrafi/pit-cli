import micromatch from 'micromatch';
import type { ChangedFile } from '../git/index.js';

export const DEFAULT_RELEVANT_GLOBS = [
  'routes/**',
  'api/**',
  'schema/**',
  'events/**',
  '**/*.proto',
  'openapi.*',
  '**/*.env.example',
  '**/config.example.*',
];

export function filterRelevantFiles(
  files: ChangedFile[],
  globs: string[] = DEFAULT_RELEVANT_GLOBS,
): ChangedFile[] {
  return files.filter((file) => micromatch.isMatch(file.path, globs));
}
