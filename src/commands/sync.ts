import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Command } from 'commander';
import { createAuthedClient, NOT_LOGGED_IN_HINT } from '../api-client/index.js';
import { configExists, readConfig, type PitConfig } from '../config/index.js';
import { getIntegrationDocPath, getPitDir } from '../config/paths.js';
import { getCurrentCommitSha, getGitIdentity } from '../git/index.js';
import { resolvePitBranch } from '../integration/branch.js';
import { pathExists } from '../fs-utils.js';

/**
 * Short human summary pushed alongside the doc — this is what `pit pull` writes into the
 * cache INDEX so Claude can decide which full docs are worth opening without reading them all.
 */
export function extractDescription(markdown: string): string {
  const overview = markdown.match(/##\s*Overview\s*\n([\s\S]*?)(?=\n##|$)/);
  if (!overview) {
    return '';
  }
  const text = (overview[1] ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ');
  return text.slice(0, 200);
}

async function requireLinkedConfig(
  cwd: string,
): Promise<{ config: PitConfig; subprojectId: string; projectSlug: string } | null> {
  if (!(await configExists(cwd))) {
    console.error('Not a PIT project. Run `pit init` first.');
    return null;
  }
  const config = await readConfig(cwd);
  if (!config.subproject_id || !config.project_slug) {
    console.error(
      'This repo is not connected to a PIT project. Run `pit connect --project <slug>`.',
    );
    return null;
  }
  return { config, subprojectId: config.subproject_id, projectSlug: config.project_slug };
}

export function registerSyncCommands(program: Command): void {
  program
    .command('push')
    .description(
      "Push this repo's .pit/INTEGRATION.md to the PIT server as a new version for the current PIT branch.",
    )
    .action(async () => {
      const cwd = process.cwd();
      const linked = await requireLinkedConfig(cwd);
      if (!linked) {
        process.exitCode = 1;
        return;
      }
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }

      const docPath = getIntegrationDocPath(cwd);
      if (!(await pathExists(docPath))) {
        console.error('No .pit/INTEGRATION.md found. Run `pit init` first.');
        process.exitCode = 1;
        return;
      }
      const content = await readFile(docPath, 'utf-8');
      const branch = await resolvePitBranch(cwd, linked.config);
      const sha = (await getCurrentCommitSha({ cwd })) ?? '';
      const identity = await getGitIdentity({ cwd });

      const result = await client.pushDoc(linked.subprojectId, {
        branch,
        content,
        description: extractDescription(content),
        source_commit_sha: sha,
        git_user_name: identity.userName ?? '',
        git_user_email: identity.userEmail ?? '',
      });
      if (!result.ok || !result.data) {
        console.error(`pit push: ${result.error?.message}`);
        process.exitCode = 1;
        return;
      }
      if (result.data.unchanged) {
        console.log(`Already up to date (v${result.data.version} on branch "${branch}").`);
      } else {
        console.log(
          `Pushed v${result.data.version} of "${linked.config.subproject_slug}" (branch "${branch}").`,
        );
      }
    });

  program
    .command('pull')
    .description(
      'Fetch the latest integration docs of every other subproject in this PIT project into .pit/cache/.',
    )
    .action(async () => {
      const cwd = process.cwd();
      const linked = await requireLinkedConfig(cwd);
      if (!linked) {
        process.exitCode = 1;
        return;
      }
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }

      const branch = await resolvePitBranch(cwd, linked.config);
      const result = await client.getProjectDocs(linked.projectSlug, branch);
      if (!result.ok || !result.data) {
        console.error(`pit pull: ${result.error?.message}`);
        process.exitCode = 1;
        return;
      }

      const cacheDir = join(getPitDir(cwd), 'cache');
      await mkdir(cacheDir, { recursive: true });

      const others = result.data.filter((d) => d.subproject_slug !== linked.config.subproject_slug);
      let written = 0;
      let unchanged = 0;
      const indexLines: string[] = [
        `# Integration docs — project "${linked.projectSlug}", branch "${branch}"`,
        '',
        'One line per subproject. Open ONLY the .pit/cache/<slug>.md files relevant to the',
        'integration you are writing.',
        '',
      ];

      for (const doc of others) {
        const header = [
          `<!-- PIT cache — do not edit. subproject: ${doc.subproject_slug} | branch: ${doc.branch} | v${doc.version} | updated: ${doc.updated_at} -->`,
          doc.description ? `<!-- description: ${doc.description} -->` : '',
        ]
          .filter(Boolean)
          .join('\n');
        const fileContent = `${header}\n\n${doc.content}`;
        const filePath = join(cacheDir, `${doc.subproject_slug}.md`);

        const existing = (await pathExists(filePath)) ? await readFile(filePath, 'utf-8') : null;
        if (existing === fileContent) {
          unchanged += 1;
        } else {
          await writeFile(filePath, fileContent, 'utf-8');
          written += 1;
        }
        indexLines.push(
          `- ${doc.subproject_slug} (v${doc.version}, branch ${doc.branch}, updated ${doc.updated_at})${doc.description ? `: ${doc.description}` : ''}`,
        );
      }

      await writeFile(join(cacheDir, 'INDEX.md'), indexLines.join('\n') + '\n', 'utf-8');

      if (others.length === 0) {
        console.log('No other subprojects have pushed integration docs yet.');
      } else {
        console.log(
          `Pulled ${others.length} doc(s) into .pit/cache/ (${written} updated, ${unchanged} unchanged).`,
        );
      }
    });
}
