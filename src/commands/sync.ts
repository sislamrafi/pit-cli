import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Command } from 'commander';
import { ApiClient } from '../api-client/client.js';
import { createAuthedClient, NOT_LOGGED_IN_HINT } from '../api-client/index.js';
import { configExists, readConfig, type PitConfig } from '../config/index.js';
import { getIntegrationDocPath, getPitDir } from '../config/paths.js';
import { getCurrentCommitSha, getGitIdentity } from '../git/index.js';
import { resolvePitBranch } from '../integration/branch.js';
import { DEFAULT_SHARED_FILE_GLOBS, discoverSharedFiles } from '../integration/sharedFiles.js';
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

interface LinkedConfig {
  config: PitConfig;
  subprojectId: string;
  projectSlug: string;
}

async function requireLinkedConfig(cwd: string): Promise<LinkedConfig | null> {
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

export interface PushSharedFilesResult {
  pushed: string[];
  unchanged: string[];
  failed: { path: string; message: string }[];
}

/**
 * Pushes the current content of each given path as a new shared-file version. No LLM
 * involvement needed — unlike INTEGRATION.md, a shared file's own content already IS the
 * artifact, there's nothing to summarize or generate. Used by both `pit push` (explicit,
 * pushes everything currently matching the glob) and the Stop hook (only the paths that
 * actually changed since the last check).
 */
export async function pushSharedFiles(
  cwd: string,
  client: ApiClient,
  subprojectId: string,
  branch: string,
  paths: string[],
): Promise<PushSharedFilesResult> {
  const result: PushSharedFilesResult = { pushed: [], unchanged: [], failed: [] };
  if (paths.length === 0) {
    return result;
  }
  const sha = (await getCurrentCommitSha({ cwd })) ?? '';
  for (const path of paths) {
    let content: string;
    try {
      content = await readFile(join(cwd, path), 'utf-8');
    } catch (error) {
      result.failed.push({ path, message: `could not read file: ${String(error)}` });
      continue;
    }
    const pushResult = await client.pushSharedFile(subprojectId, {
      branch,
      path,
      content,
      source_commit_sha: sha,
    });
    if (!pushResult.ok || !pushResult.data) {
      result.failed.push({ path, message: pushResult.error?.message ?? 'unknown error' });
    } else if (pushResult.data.unchanged) {
      result.unchanged.push(path);
    } else {
      result.pushed.push(path);
    }
  }
  return result;
}

export function registerSyncCommands(program: Command): void {
  program
    .command('push')
    .description(
      "Push this repo's .pit/INTEGRATION.md and any shared files (proto, schemas, shared config) to the PIT server for the current PIT branch.",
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

      const sharedGlobs = linked.config.shared_file_globs ?? DEFAULT_SHARED_FILE_GLOBS;
      const sharedPaths = await discoverSharedFiles(cwd, sharedGlobs);
      if (sharedPaths.length > 0) {
        const sharedResult = await pushSharedFiles(
          cwd,
          client,
          linked.subprojectId,
          branch,
          sharedPaths,
        );
        if (sharedResult.pushed.length > 0) {
          console.log(
            `Pushed ${sharedResult.pushed.length} shared file(s): ${sharedResult.pushed.join(', ')}`,
          );
        }
        if (sharedResult.failed.length > 0) {
          for (const f of sharedResult.failed) {
            console.error(`pit push: failed to push shared file "${f.path}": ${f.message}`);
          }
          process.exitCode = 1;
        }
      }
    });

  program
    .command('pull')
    .description(
      'Fetch the latest integration docs and shared files of every other subproject in this PIT project into .pit/cache/ and .pit/shared/.',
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

      const docsResult = await client.getProjectDocs(linked.projectSlug, branch);
      if (!docsResult.ok || !docsResult.data) {
        console.error(`pit pull: ${docsResult.error?.message}`);
        process.exitCode = 1;
        return;
      }
      const filesResult = await client.getProjectFiles(linked.projectSlug, branch);
      if (!filesResult.ok || !filesResult.data) {
        console.error(`pit pull: ${filesResult.error?.message}`);
        process.exitCode = 1;
        return;
      }

      const cacheDir = join(getPitDir(cwd), 'cache');
      const sharedDir = join(getPitDir(cwd), 'shared');
      await mkdir(cacheDir, { recursive: true });

      const otherDocs = docsResult.data.filter(
        (d) => d.subproject_slug !== linked.config.subproject_slug,
      );
      const otherFiles = filesResult.data.filter(
        (f) => f.subproject_slug !== linked.config.subproject_slug,
      );

      let docsWritten = 0;
      let docsUnchanged = 0;
      const indexLines: string[] = [
        `# Integration docs & shared files — project "${linked.projectSlug}", branch "${branch}"`,
        '',
        'One line per subproject/file. Open ONLY the .pit/cache/<slug>.md and .pit/shared/ files',
        'relevant to the integration you are writing.',
        '',
        '## Subprojects',
        '',
      ];

      for (const doc of otherDocs) {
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
          docsUnchanged += 1;
        } else {
          await writeFile(filePath, fileContent, 'utf-8');
          docsWritten += 1;
        }
        indexLines.push(
          `- ${doc.subproject_slug} (v${doc.version}, branch ${doc.branch}, updated ${doc.updated_at})${doc.description ? `: ${doc.description}` : ''}`,
        );
      }

      let filesWritten = 0;
      let filesUnchanged = 0;
      if (otherFiles.length > 0) {
        indexLines.push('', '## Shared files', '');
      }
      for (const shared of otherFiles) {
        const filePath = join(sharedDir, shared.subproject_slug, shared.path);
        await mkdir(dirname(filePath), { recursive: true });

        const existing = (await pathExists(filePath)) ? await readFile(filePath, 'utf-8') : null;
        if (existing === shared.content) {
          filesUnchanged += 1;
        } else {
          await writeFile(filePath, shared.content, 'utf-8');
          filesWritten += 1;
        }
        indexLines.push(
          `- .pit/shared/${shared.subproject_slug}/${shared.path} (from ${shared.subproject_slug}, v${shared.version}, branch ${shared.branch}, updated ${shared.updated_at})`,
        );
      }

      await writeFile(join(cacheDir, 'INDEX.md'), indexLines.join('\n') + '\n', 'utf-8');

      if (otherDocs.length === 0 && otherFiles.length === 0) {
        console.log('No other subprojects have pushed integration docs or shared files yet.');
      } else {
        console.log(
          `Pulled ${otherDocs.length} doc(s) (${docsWritten} updated, ${docsUnchanged} unchanged) and ` +
            `${otherFiles.length} shared file(s) (${filesWritten} updated, ${filesUnchanged} unchanged).`,
        );
      }
    });
}
