import { describe, expect, test } from 'bun:test';
import { filterRelevantFiles, DEFAULT_RELEVANT_GLOBS } from './relevantFiles.js';
import type { ChangedFile } from '../git/index.js';

function file(path: string): ChangedFile {
  return { path, status: 'modified' };
}

describe('filterRelevantFiles', () => {
  test('matches default integration-relevant paths', () => {
    const files = [
      file('routes/users.ts'),
      file('api/v1/handler.ts'),
      file('schema/user.sql'),
      file('events/user-created.ts'),
      file('proto/service.proto'),
      file('openapi.yaml'),
      file('config.example.json'),
      file('service.env.example'),
      file('main.py'),
      file('app.py'),
      file('server.py'),
      file('index.js'),
      file('index.ts'),
      file('server.js'),
      file('server.ts'),
    ];
    const matched = filterRelevantFiles(files, DEFAULT_RELEVANT_GLOBS);
    expect(matched).toHaveLength(files.length);
  });

  test('does not match unrelated files', () => {
    const files = [file('README.md'), file('src/utils.ts'), file('package.json')];
    expect(filterRelevantFiles(files, DEFAULT_RELEVANT_GLOBS)).toEqual([]);
  });

  test('respects a custom glob override', () => {
    const files = [file('routes/users.ts'), file('custom/thing.ts')];
    expect(filterRelevantFiles(files, ['custom/**'])).toEqual([file('custom/thing.ts')]);
  });
});
