import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { execa } from 'execa';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from './init.js';
import { readConfig } from '../config/index.js';
import { pathExists } from '../fs-utils.js';
import { STOP_HOOK_COMMAND, type ClaudeSettings } from './hookInstall.js';

let repoDir: string;

beforeEach(async () => {
  repoDir = await mkdtemp(join(tmpdir(), 'pit-init-test-'));
  await execa('git', ['init', '-q'], { cwd: repoDir });
  await execa('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  await execa('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
});

afterEach(async () => {
  await rm(repoDir, { recursive: true, force: true });
});

describe('runInit', () => {
  test('writes config, .pit/INTEGRATION.md, Stop hook, and skill', async () => {
    await runInit(repoDir, { name: 'auth-service' });

    const config = await readConfig(repoDir);
    expect(config.subproject_name).toBe('auth-service');

    const integrationDoc = await readFile(join(repoDir, '.pit', 'INTEGRATION.md'), 'utf-8');
    expect(integrationDoc).toContain('# auth-service — Integration Guide');
    expect(integrationDoc).toContain('## Public API');

    const settings = JSON.parse(
      await readFile(join(repoDir, '.claude', 'settings.json'), 'utf-8'),
    ) as ClaudeSettings;
    expect(settings.hooks?.Stop?.[0]?.hooks[0]?.command).toBe(STOP_HOOK_COMMAND);

    const skillExists = await pathExists(
      join(repoDir, '.claude', 'skills', 'pit-integration', 'SKILL.md'),
    );
    expect(skillExists).toBe(true);
  });

  test('running init twice is idempotent and keeps the same subproject name', async () => {
    await runInit(repoDir, { name: 'auth-service' });
    await runInit(repoDir, { name: 'ignored-second-name' });

    const config = await readConfig(repoDir);
    expect(config.subproject_name).toBe('auth-service');

    const settings = JSON.parse(
      await readFile(join(repoDir, '.claude', 'settings.json'), 'utf-8'),
    ) as ClaudeSettings;
    expect(settings.hooks?.Stop).toHaveLength(1);
  });
});
