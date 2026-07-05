import type { ApiClientConfig, ApiResult } from './types.js';

export class NotImplementedError extends Error {
  constructor(methodName: string) {
    super(`ApiClient.${methodName} is not implemented yet (server not built).`);
    this.name = 'NotImplementedError';
  }
}

export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  login(_email: string, _password: string): Promise<ApiResult<{ token: string }>> {
    throw new NotImplementedError('login');
  }

  createOrg(_name: string): Promise<ApiResult<{ orgId: string }>> {
    throw new NotImplementedError('createOrg');
  }

  createProject(_orgId: string, _name: string): Promise<ApiResult<{ projectId: string }>> {
    throw new NotImplementedError('createProject');
  }

  pullIntegrationDoc(
    _subprojectId: string,
  ): Promise<ApiResult<{ content: string; version: number }>> {
    throw new NotImplementedError('pullIntegrationDoc');
  }

  pushIntegrationDoc(
    _subprojectId: string,
    _content: string,
  ): Promise<ApiResult<{ version: number }>> {
    throw new NotImplementedError('pushIntegrationDoc');
  }
}
