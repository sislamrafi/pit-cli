import { Command } from 'commander';
import packageJson from '../package.json' with { type: 'json' };
import { registerCommands } from './commands/index.js';

export function createProgram(): Command {
  const program = new Command();

  program
    .name('pit')
    .description('PIT (Project Integration Tool) — keeps INTEGRATION.md fresh across services.')
    .version(packageJson.version, '-v, --version', 'output the current version');

  registerCommands(program);

  return program;
}
