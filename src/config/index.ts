import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { getConfigPath, getPitDir } from './paths.js';
import { pitConfigSchema, type PitConfig } from './schema.js';

export class ConfigNotFoundError extends Error {
  constructor(configPath: string) {
    super(`No PIT config found at ${configPath}. Run \`pit init\` first.`);
    this.name = 'ConfigNotFoundError';
  }
}

export class ConfigParseError extends Error {
  constructor(
    message: string,
    public override readonly cause: unknown,
  ) {
    super(message);
    this.name = 'ConfigParseError';
  }
}

export async function configExists(cwd?: string): Promise<boolean> {
  try {
    await readFile(getConfigPath(cwd), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

export async function readConfig(cwd?: string): Promise<PitConfig> {
  const configPath = getConfigPath(cwd);
  let raw: string;
  try {
    raw = await readFile(configPath, 'utf-8');
  } catch {
    throw new ConfigNotFoundError(configPath);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (error) {
    throw new ConfigParseError(`Failed to parse ${configPath} as JSON`, error);
  }

  const result = pitConfigSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new ConfigParseError(`Invalid PIT config at ${configPath}`, result.error);
  }
  return result.data;
}

export async function writeConfig(config: PitConfig, cwd?: string): Promise<void> {
  await mkdir(getPitDir(cwd), { recursive: true });
  await writeFile(getConfigPath(cwd), JSON.stringify(config, null, 2) + '\n', 'utf-8');
}

export function createDefaultConfig(input: {
  subprojectName: string;
  initialBranch?: string | null;
  initialSha?: string | null;
}): PitConfig {
  const lastProcessedShaByBranch: Record<string, string> = {};
  if (input.initialBranch && input.initialSha) {
    lastProcessedShaByBranch[input.initialBranch] = input.initialSha;
  }
  return {
    subproject_name: input.subprojectName,
    server_url: null,
    created_at: new Date().toISOString(),
    last_processed_sha_by_branch: lastProcessedShaByBranch,
    last_relevant_diff_hash_by_branch: {},
    last_shared_files_hash_by_branch: {},
    branch_mode: 'auto',
  };
}

export type { PitConfig } from './schema.js';
