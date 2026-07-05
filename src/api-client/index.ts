import { ApiClient } from './client.js';
import type { ApiClientConfig } from './types.js';

export { ApiClient, NotImplementedError } from './client.js';
export type { ApiClientConfig, ApiResult, ApiError } from './types.js';

export function createApiClient(config: ApiClientConfig): ApiClient {
  return new ApiClient(config);
}
