import type { Command } from 'commander';
import { createAuthedClient, NOT_LOGGED_IN_HINT } from '../api-client/index.js';
import { configExists, readConfig, writeConfig } from '../config/index.js';
import { isGitRepository, getRepoInfo } from '../git/index.js';
import { readCredentials } from '../credentials.js';

export function registerProjectCommands(program: Command): void {
  const project = program.command('project').description('Manage PIT projects on the server.');

  project
    .command('create <name>')
    .description('Create a new project (a group of services that integrate with each other).')
    .action(async (name: string) => {
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }
      const result = await client.createProject(name);
      if (!result.ok || !result.data) {
        console.error(`pit project create: ${result.error?.message}`);
        process.exitCode = 1;
        return;
      }
      console.log(`Created project "${result.data.name}" (slug: ${result.data.slug}).`);
      console.log(`Connect a repo to it with: pit connect --project ${result.data.slug}`);
    });

  project
    .command('list')
    .description('List projects you belong to.')
    .action(async () => {
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }
      const result = await client.listProjects();
      if (!result.ok || !result.data) {
        console.error(`pit project list: ${result.error?.message}`);
        process.exitCode = 1;
        return;
      }
      if (result.data.length === 0) {
        console.log('No projects yet. Create one with: pit project create <name>');
        return;
      }
      for (const p of result.data) {
        console.log(`${p.slug}\t${p.name}\t(${p.role ?? 'member'})`);
      }
    });

  program
    .command('connect')
    .description(
      'Register this repo as a subproject of a PIT project (auto-detects name from the git remote).',
    )
    .requiredOption('--project <slug>', 'the project to connect this repo to')
    .option('--name <name>', 'subproject name (default: repo name from git remote, or folder name)')
    .action(async (options: { project: string; name?: string }) => {
      const cwd = process.cwd();
      if (!(await isGitRepository({ cwd }))) {
        console.error('pit connect: not a git repository. Run `git init` first.');
        process.exitCode = 1;
        return;
      }
      if (!(await configExists(cwd))) {
        console.error('pit connect: not initialized. Run `pit init` first.');
        process.exitCode = 1;
        return;
      }
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }

      const config = await readConfig(cwd);
      const repoInfo = await getRepoInfo({ cwd });
      const name = options.name ?? repoInfo.parsed?.repo ?? config.subproject_name;

      const result = await client.createSubproject(options.project, name, repoInfo.remoteUrl ?? '');
      if (!result.ok || !result.data) {
        console.error(`pit connect: ${result.error?.message}`);
        process.exitCode = 1;
        return;
      }

      const credentials = await readCredentials();
      await writeConfig(
        {
          ...config,
          server_url: credentials?.api_url ?? config.server_url,
          project_slug: options.project,
          subproject_id: result.data.id,
          subproject_slug: result.data.slug,
        },
        cwd,
      );

      console.log(
        `${result.data.existing ? 'Reconnected' : 'Connected'} this repo as "${result.data.slug}" in project "${options.project}".`,
      );
      if (repoInfo.remoteUrl) {
        console.log(`Git remote: ${repoInfo.remoteUrl}`);
      }
      console.log('Push your integration doc with: pit push');
    });
}
