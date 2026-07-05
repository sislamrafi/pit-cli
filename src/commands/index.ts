import type { Command } from 'commander';
import { registerInitCommand } from './init.js';
import { registerHookCommand } from './hookInstall.js';
import { registerRunStopCheckCommand } from './runStopCheck.js';
import { registerStatusCommand } from './status.js';

export function registerCommands(program: Command): void {
  registerInitCommand(program);
  registerHookCommand(program);
  registerRunStopCheckCommand(program);
  registerStatusCommand(program);
}
