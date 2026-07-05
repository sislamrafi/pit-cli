import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Command } from 'commander';
import { pathExists } from '../fs-utils.js';
import { PIT_INTEGRATION_SKILL } from '../templates/skill.js';

export const STOP_HOOK_COMMAND = 'pit run-stop-check';

interface CommandHook {
  type: string;
  command: string;
}

interface HookMatcherEntry {
  matcher?: string;
  hooks: CommandHook[];
}

export interface ClaudeSettings {
  hooks?: Record<string, HookMatcherEntry[]>;
  [key: string]: unknown;
}

export function mergeStopHook(settings: ClaudeSettings): ClaudeSettings {
  const stopEntries = settings.hooks?.Stop ?? [];
  const alreadyInstalled = stopEntries.some((entry) =>
    entry.hooks.some((hook) => hook.command === STOP_HOOK_COMMAND),
  );
  if (alreadyInstalled) {
    return settings;
  }

  return {
    ...settings,
    hooks: {
      ...settings.hooks,
      Stop: [...stopEntries, { hooks: [{ type: 'command', command: STOP_HOOK_COMMAND }] }],
    },
  };
}

export async function installHook(cwd: string): Promise<void> {
  const claudeDir = join(cwd, '.claude');
  await mkdir(claudeDir, { recursive: true });

  const settingsPath = join(claudeDir, 'settings.json');
  let settings: ClaudeSettings = {};
  if (await pathExists(settingsPath)) {
    const raw = await readFile(settingsPath, 'utf-8');
    try {
      settings = JSON.parse(raw) as ClaudeSettings;
    } catch (error) {
      throw new Error(
        `pit hook install: failed to parse ${settingsPath} as JSON: ${String(error)}`,
      );
    }
  }

  const merged = mergeStopHook(settings);
  await writeFile(settingsPath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');

  const skillDir = join(claudeDir, 'skills', 'pit-integration');
  await mkdir(skillDir, { recursive: true });
  await writeFile(join(skillDir, 'SKILL.md'), PIT_INTEGRATION_SKILL, 'utf-8');

  console.log('pit hook install: Stop hook + pit-integration skill installed in .claude/.');
}

export function registerHookCommand(program: Command): void {
  const hook = program
    .command('hook')
    .description('Manage the PIT Claude Code Stop hook and skill.');

  hook
    .command('install')
    .description('Install the Stop hook and pit-integration skill into .claude/.')
    .action(async () => {
      await installHook(process.cwd());
    });
}
