import { mkdir, readFile, writeFile, rm, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const credentialsSchema = z.object({
  api_url: z.string().url(),
  web_url: z.string().url(),
  token: z.string().min(1),
  email: z.string().optional(),
});

export type Credentials = z.infer<typeof credentialsSchema>;

function credentialsDir(): string {
  return join(homedir(), '.pit');
}

function credentialsPath(): string {
  return join(credentialsDir(), 'credentials.json');
}

export async function readCredentials(): Promise<Credentials | null> {
  try {
    const raw = await readFile(credentialsPath(), 'utf-8');
    const parsed = credentialsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function writeCredentials(credentials: Credentials): Promise<void> {
  await mkdir(credentialsDir(), { recursive: true });
  const path = credentialsPath();
  await writeFile(path, JSON.stringify(credentials, null, 2) + '\n', 'utf-8');
  // The token is a long-lived secret — keep the file readable by this user only.
  await chmod(path, 0o600);
}

export async function clearCredentials(): Promise<boolean> {
  try {
    await rm(credentialsPath());
    return true;
  } catch {
    return false;
  }
}
