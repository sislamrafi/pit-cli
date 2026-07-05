import { basename, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Command } from 'commander';
import { isGitRepository, getCurrentBranch, getCurrentCommitSha } from '../git/index.js';
import { configExists, readConfig, writeConfig, createDefaultConfig } from '../config/index.js';
import { getPitDir, getIntegrationDocPath } from '../config/paths.js';
import { createIntegrationDocTemplate } from '../templates/integrationDoc.js';
import { pathExists } from '../fs-utils.js';
import { installHook } from './hookInstall.js';

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description(
      'Initialize PIT for this repo: writes .pit/config.json and .pit/INTEGRATION.md, and installs the Stop hook + skill.',
    )
    .option('--name <subprojectName>', 'subproject name (skips the interactive prompt)')
    .action(async (options: { name?: string }) => {
      await runInit(process.cwd(), options);
    });
}

async function promptForSubprojectName(cwd: string): Promise<string> {
  const defaultName = basename(cwd);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`Subproject name [${defaultName}]: `)).trim();
    return answer.length > 0 ? answer : defaultName;
  } finally {
    rl.close();
  }
}

export async function runInit(cwd: string, options: { name?: string }): Promise<void> {
  if (!(await isGitRepository({ cwd }))) {
    console.error('pit init: this directory is not a git repository. Run `git init` first.');
    process.exitCode = 1;
    return;
  }

  const hasClaudeDir = await pathExists(join(cwd, '.claude'));
  const hasClaudeMd = await pathExists(join(cwd, 'CLAUDE.md'));
  if (!hasClaudeDir && !hasClaudeMd) {
    console.warn(
      'pit init: warning — no .claude/ directory or CLAUDE.md found in this repo. Continuing anyway.',
    );
  }

  let subprojectName: string;
  if (await configExists(cwd)) {
    const existing = await readConfig(cwd);
    subprojectName = existing.subproject_name;
    console.log(`pit init: already initialized as "${subprojectName}".`);
  } else {
    subprojectName = options.name ?? (await promptForSubprojectName(cwd));
    // Baseline the current branch against its current HEAD (if any commits exist yet) so
    // the very next integration-relevant change on THIS branch is detected on the first
    // real Stop hook run, rather than being silently consumed as "establishing the baseline".
    const initialBranch = await getCurrentBranch({ cwd });
    const initialSha = await getCurrentCommitSha({ cwd });
    await writeConfig(createDefaultConfig({ subprojectName, initialBranch, initialSha }), cwd);
    console.log(`pit init: wrote .pit/config.json for "${subprojectName}".`);
  }

  const integrationMdPath = getIntegrationDocPath(cwd);
  if (!(await pathExists(integrationMdPath))) {
    await mkdir(getPitDir(cwd), { recursive: true });
    await writeFile(integrationMdPath, createIntegrationDocTemplate(subprojectName), 'utf-8');
    console.log('pit init: created .pit/INTEGRATION.md.');
  }

  await installHook(cwd);
}
