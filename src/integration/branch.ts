import { getCurrentBranch } from '../git/index.js';
import type { PitConfig } from '../config/index.js';

/**
 * The branch PIT labels integration docs with. In `auto` mode it always mirrors the checked-out
 * git branch (switch git branch → PIT follows). In `manual` mode the user hard-switched with
 * `pit branch <name>` and git branch changes must NOT override it until `pit branch --auto`.
 */
export async function resolvePitBranch(cwd: string, config: PitConfig): Promise<string> {
  if (config.branch_mode === 'manual' && config.manual_branch) {
    return config.manual_branch;
  }
  return (await getCurrentBranch({ cwd })) ?? 'main';
}
