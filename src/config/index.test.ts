import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  configExists,
  readConfig,
  writeConfig,
  createDefaultConfig,
  ConfigNotFoundError,
  ConfigParseError,
} from './index.js';

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'pit-config-test-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('createDefaultConfig', () => {
  test('builds a config with null server_url and a timestamp', () => {
    const config = createDefaultConfig({ subprojectName: 'auth-service' });
    expect(config.subproject_name).toBe('auth-service');
    expect(config.server_url).toBeNull();
    expect(() => new Date(config.created_at).toISOString()).not.toThrow();
  });
});

describe('configExists', () => {
  test('returns false when no config has been written', async () => {
    expect(await configExists(workDir)).toBe(false);
  });

  test('returns true after writeConfig', async () => {
    await writeConfig(createDefaultConfig({ subprojectName: 'svc' }), workDir);
    expect(await configExists(workDir)).toBe(true);
  });
});

describe('writeConfig / readConfig', () => {
  test('round-trips a config through disk', async () => {
    const original = createDefaultConfig({ subprojectName: 'billing-worker' });
    await writeConfig(original, workDir);
    const loaded = await readConfig(workDir);
    expect(loaded).toEqual(original);
  });

  test('creates the .pit directory if missing', async () => {
    await writeConfig(createDefaultConfig({ subprojectName: 'svc' }), workDir);
    expect(await configExists(workDir)).toBe(true);
  });
});

describe('readConfig error handling', () => {
  test('throws ConfigNotFoundError when no config exists', async () => {
    // bun-types declares `.rejects.toThrow()` as returning `void`, not `Promise<void>`,
    // even though the assertion runs asynchronously — the await is required at runtime.
    // eslint-disable-next-line @typescript-eslint/await-thenable
    await expect(readConfig(workDir)).rejects.toThrow(ConfigNotFoundError);
  });

  test('throws ConfigParseError on invalid JSON', async () => {
    await mkdir(join(workDir, '.pit'), { recursive: true });
    await writeFile(join(workDir, '.pit', 'config.json'), '{ not valid json', 'utf-8');
    // eslint-disable-next-line @typescript-eslint/await-thenable
    await expect(readConfig(workDir)).rejects.toThrow(ConfigParseError);
  });

  test('throws ConfigParseError on schema mismatch', async () => {
    await mkdir(join(workDir, '.pit'), { recursive: true });
    await writeFile(
      join(workDir, '.pit', 'config.json'),
      JSON.stringify({ subproject_name: '' }),
      'utf-8',
    );
    // eslint-disable-next-line @typescript-eslint/await-thenable
    await expect(readConfig(workDir)).rejects.toThrow(ConfigParseError);
  });
});
