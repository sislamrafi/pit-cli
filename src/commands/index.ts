import type { Command } from 'commander';
import { registerInitCommand } from './init.js';
import { registerHookCommand } from './hookInstall.js';
import { registerRunStopCheckCommand } from './runStopCheck.js';
import { registerStatusCommand } from './status.js';
import { registerAuthCommands } from './auth.js';
import { registerProjectCommands } from './project.js';
import { registerBranchCommand } from './branch.js';
import { registerSyncCommands } from './sync.js';

export function registerCommands(program: Command): void {
  registerInitCommand(program);
  registerHookCommand(program);
  registerRunStopCheckCommand(program);
  registerStatusCommand(program);
  registerAuthCommands(program);
  registerProjectCommands(program);
  registerBranchCommand(program);
  registerSyncCommands(program);
}
