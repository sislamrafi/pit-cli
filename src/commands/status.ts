import type { Command } from 'commander';
import { configExists, readConfig } from '../config/index.js';
import { getCurrentBranch, getCurrentCommitSha, getChangedFilesSince } from '../git/index.js';
import { DEFAULT_RELEVANT_GLOBS, filterRelevantFiles } from '../integration/relevantFiles.js';
import { buildDiffText, hashRelevantDiff } from './runStopCheck.js';

export function registerStatusCommand(program: Command): void {
  program
    .command('status')
    .description('Show PIT sync status for this repo.')
    .action(async () => {
      await runStatus(process.cwd());
    });
}

export async function runStatus(cwd: string): Promise<void> {
  if (!(await configExists(cwd))) {
    console.log('Not initialized. Run `pit init`.');
    process.exitCode = 1;
    return;
  }

  const config = await readConfig(cwd);
  const currentSha = await getCurrentCommitSha({ cwd });
  const branch = await getCurrentBranch({ cwd });
  const lastProcessedSha = branch ? config.last_processed_sha_by_branch[branch] : undefined;

  console.log(`Subproject:            ${config.subproject_name}`);
  console.log(`Branch:                ${branch ?? '(detached HEAD)'}`);
  console.log(`Last processed commit: ${lastProcessedSha ?? '(none yet)'}`);
  console.log(`Current HEAD:          ${currentSha ?? '(no commits)'}`);

  if (!currentSha || !branch) {
    return;
  }
  if (!lastProcessedSha) {
    console.log(
      'Status: no baseline recorded yet for this branch — next Stop hook run will set one.',
    );
    return;
  }

  // No `lastProcessedSha === currentSha` short-circuit: HEAD often doesn't move between Stop
  // hook runs, so "same commit" doesn't mean "nothing pending" — see runStopCheck.ts for why.
  const changedFiles = await getChangedFilesSince(lastProcessedSha, { cwd });
  const globs = config.integration_relevant_globs ?? DEFAULT_RELEVANT_GLOBS;
  const relevantFiles = filterRelevantFiles(changedFiles, globs);

  if (relevantFiles.length > 0) {
    const diffHash = hashRelevantDiff(
      relevantFiles,
      await buildDiffText(cwd, lastProcessedSha, relevantFiles),
    );
    const alreadyProcessed = diffHash === config.last_relevant_diff_hash_by_branch[branch];
    console.log(
      `Status: STALE — ${relevantFiles.length} integration-relevant file(s) changed since last check${alreadyProcessed ? ' (already processed, unchanged since)' : ''}:`,
    );
    for (const file of relevantFiles) {
      console.log(`  ${file.status}: ${file.path}`);
    }
  } else if (changedFiles.length > 0) {
    console.log(
      `Status: ${changedFiles.length} file(s) changed since last check, none integration-relevant.`,
    );
  } else {
    console.log('Status: up to date.');
  }
}
