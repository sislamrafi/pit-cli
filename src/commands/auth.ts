import { randomBytes } from 'node:crypto';
import { execa } from 'execa';
import type { Command } from 'commander';
import { ApiClient } from '../api-client/client.js';
import { createAuthedClient, NOT_LOGGED_IN_HINT } from '../api-client/index.js';
import { readCredentials, writeCredentials, clearCredentials } from '../credentials.js';

const DEFAULT_API_URL = 'http://localhost:4000';
const DEFAULT_WEB_URL = 'http://localhost:3000';
const LOGIN_TIMEOUT_MS = 180_000;

async function openBrowser(url: string): Promise<void> {
  const command =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  await execa(command[0] as string, command.slice(1), { reject: false });
}

/**
 * Browser hand-off login: start a throwaway localhost HTTP server, send the user to the PIT
 * website's /cli-auth page with our port + a random state, and wait for the site to redirect
 * back to us with a freshly minted token. `--token` skips all of that for headless machines.
 */
async function loginViaBrowser(apiUrl: string, webUrl: string): Promise<string> {
  const state = randomBytes(16).toString('hex');

  return await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      void server.stop(true);
      reject(new Error('timed out waiting for browser login (3 minutes)'));
    }, LOGIN_TIMEOUT_MS);

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== '/callback') {
          return new Response('not found', { status: 404 });
        }
        const token = url.searchParams.get('token');
        const gotState = url.searchParams.get('state');
        if (!token || gotState !== state) {
          return new Response('PIT login failed: bad state or missing token.', { status: 400 });
        }
        clearTimeout(timeout);
        queueMicrotask(() => {
          void server.stop(true);
          resolve(token);
        });
        return new Response(
          '<html><body style="font-family:sans-serif"><h2>✅ PIT CLI logged in</h2><p>You can close this tab and return to the terminal.</p></body></html>',
          { headers: { 'Content-Type': 'text/html' } },
        );
      },
    });

    const loginUrl = `${webUrl}/cli-auth?port=${server.port}&state=${state}`;
    console.log(`Opening browser to log in:\n  ${loginUrl}`);
    console.log('(If the browser does not open, visit that URL manually.)');
    void openBrowser(loginUrl);
  });
}

export async function runLogin(options: {
  token?: string;
  api: string;
  web: string;
}): Promise<void> {
  const token = options.token ?? (await loginViaBrowser(options.api, options.web));

  const client = new ApiClient({ baseUrl: options.api, token });
  const me = await client.me();
  if (!me.ok || !me.data) {
    console.error(`pit login: token validation failed — ${me.error?.message ?? 'unknown error'}`);
    process.exitCode = 1;
    return;
  }

  await writeCredentials({
    api_url: options.api,
    web_url: options.web,
    token,
    email: me.data.email,
  });
  console.log(`Logged in as ${me.data.email}. Credentials saved to ~/.pit/credentials.json.`);
}

export function registerAuthCommands(program: Command): void {
  program
    .command('login')
    .description('Log in to the PIT server (opens the browser; --token for headless).')
    .option('--token <token>', 'paste an access token directly instead of using the browser')
    .option('--api <url>', 'PIT API server URL', DEFAULT_API_URL)
    .option('--web <url>', 'PIT website URL (for the browser login page)', DEFAULT_WEB_URL)
    .action(async (options: { token?: string; api: string; web: string }) => {
      await runLogin(options);
    });

  program
    .command('logout')
    .description('Remove saved PIT credentials from this machine.')
    .action(async () => {
      const removed = await clearCredentials();
      console.log(removed ? 'Logged out.' : 'No saved credentials found.');
    });

  program
    .command('whoami')
    .description('Show the logged-in PIT user.')
    .action(async () => {
      const client = await createAuthedClient();
      if (!client) {
        console.error(NOT_LOGGED_IN_HINT);
        process.exitCode = 1;
        return;
      }
      const me = await client.me();
      if (!me.ok || !me.data) {
        console.error(`Stored token is no longer valid: ${me.error?.message ?? 'unknown error'}`);
        process.exitCode = 1;
        return;
      }
      const credentials = await readCredentials();
      console.log(`${me.data.email} (${me.data.name || 'no name'}) @ ${credentials?.api_url}`);
    });
}
