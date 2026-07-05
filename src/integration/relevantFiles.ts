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
  // Many small services (a FastAPI/Flask app, a single-file Express server) define their
  // whole public API directly in one root entrypoint rather than a routes/ or api/ folder.
  'main.py',
  'app.py',
  'server.py',
  'index.js',
  'index.ts',
  'server.js',
  'server.ts',
];

export function filterRelevantFiles(
  files: ChangedFile[],
  globs: string[] = DEFAULT_RELEVANT_GLOBS,
): ChangedFile[] {
  return files.filter((file) => micromatch.isMatch(file.path, globs));
}
