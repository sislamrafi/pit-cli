import type { Command } from 'commander';
import { configExists, readConfig, writeConfig } from '../config/index.js';
import { getCurrentBranch } from '../git/index.js';
import { resolvePitBranch } from '../integration/branch.js';

export function registerBranchCommand(program: Command): void {
  program
    .command('branch [name]')
    .description(
      'Show or switch the PIT branch. By default PIT follows the git branch; `pit branch <name>` hard-switches (git changes no longer move it); `pit branch --auto` re-links to git.',
    )
    .option('--auto', 're-link the PIT branch to follow the checked-out git branch')
    .action(async (name: string | undefined, options: { auto?: boolean }) => {
      const cwd = process.cwd();
      if (!(await configExists(cwd))) {
        console.error('Not a PIT project. Run `pit init` first.');
        process.exitCode = 1;
        return;
      }
      const config = await readConfig(cwd);

      if (options.auto) {
        await writeConfig({ ...config, branch_mode: 'auto', manual_branch: undefined }, cwd);
        const branch = await getCurrentBranch({ cwd });
        console.log(`PIT branch now follows git (currently: ${branch ?? 'main'}).`);
        return;
      }

      if (name) {
        await writeConfig({ ...config, branch_mode: 'manual', manual_branch: name }, cwd);
        console.log(
          `PIT branch hard-switched to "${name}". Git branch changes will no longer move it; run \`pit branch --auto\` to re-link.`,
        );
        return;
      }

      const effective = await resolvePitBranch(cwd, config);
      const gitBranch = await getCurrentBranch({ cwd });
      if (config.branch_mode === 'manual') {
        console.log(`PIT branch: ${effective} (manual — git is on "${gitBranch ?? '?'}")`);
      } else {
        console.log(`PIT branch: ${effective} (auto — following git)`);
      }
    });
}
