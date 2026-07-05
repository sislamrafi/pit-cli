import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Command } from 'commander';
import { pathExists } from '../fs-utils.js';
import { PIT_INTEGRATION_SKILL } from '../templates/skill.js';

export const STOP_HOOK_COMMAND = 'pit run-stop-check';

/**
 * Recognizes any variant of the pit stop-check command — bare (`pit run-stop-check`) or an
 * absolute path (`/Users/x/.bun/bin/pit run-stop-check`) — so install can find and replace
 * its own earlier entries without ever touching hooks owned by other tools.
 */
export function isPitStopHookCommand(command: string): boolean {
  return /(^|[/\\])pit(\.exe)? run-stop-check$/.test(command) || command === STOP_HOOK_COMMAND;
}

/**
 * The command to write into settings.json. Uses the absolute path of the currently running
 * pit executable when available: hooks fired from a GUI-launched host (e.g. the Claude Code
 * VS Code extension) often run with a minimal PATH that doesn't include where pit was
 * installed, so a bare `pit` would fail with "command not found" there.
 */
export function resolveStopHookCommand(): string {
  const exe = process.execPath;
  if (basename(exe).startsWith('pit')) {
    return `${exe} run-stop-check`;
  }
  // Not running as the compiled binary (e.g. `bun run src/index.ts` during development) —
  // fall back to relying on PATH.
  return STOP_HOOK_COMMAND;
}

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

export function mergeStopHook(
  settings: ClaudeSettings,
  command: string = STOP_HOOK_COMMAND,
): ClaudeSettings {
  const stopEntries = settings.hooks?.Stop ?? [];

  // Drop any earlier pit-owned entries (they may point at a stale binary path), keep
  // everything else untouched, then append the current command.
  const withoutPit = stopEntries
    .map((entry) => ({
      ...entry,
      hooks: entry.hooks.filter((hook) => !isPitStopHookCommand(hook.command)),
    }))
    .filter((entry) => entry.hooks.length > 0);

  return {
    ...settings,
    hooks: {
      ...settings.hooks,
      Stop: [...withoutPit, { hooks: [{ type: 'command', command }] }],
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

  const merged = mergeStopHook(settings, resolveStopHookCommand());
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
