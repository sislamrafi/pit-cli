import type { Command } from 'commander';

/**
 * Registers all `pit` subcommands onto the program. Empty in Phase 0 —
 * `--version`/`--help` are handled by commander itself in cli.ts. Later
 * phases (init, hook install/uninstall, context pull/push, etc.) add
 * their commands here.
 */
export function registerCommands(_program: Command): void {
  // No subcommands yet.
}
