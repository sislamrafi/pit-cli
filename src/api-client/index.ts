import { ApiClient } from './client.js';
import { readCredentials } from '../credentials.js';
import type { ApiClientConfig } from './types.js';

export { ApiClient } from './client.js';
export type {
  Me,
  Project,
  Subproject,
  DocVersion,
  LatestDoc,
  ProjectDoc,
  SharedFileVersion,
  ProjectSharedFile,
} from './client.js';
export type { ApiClientConfig, ApiResult, ApiError } from './types.js';

export function createApiClient(config: ApiClientConfig): ApiClient {
  return new ApiClient(config);
}

/**
 * The client every authenticated command uses: built from the saved ~/.pit/credentials.json.
 * Returns null when the user has never run `pit login` (callers print a friendly hint).
 */
export async function createAuthedClient(): Promise<ApiClient | null> {
  const credentials = await readCredentials();
  if (!credentials) {
    return null;
  }
  return new ApiClient({ baseUrl: credentials.api_url, token: credentials.token });
}

export const NOT_LOGGED_IN_HINT =
  'Not logged in. Run `pit login` (or `pit login --token <token>` for headless use).';
