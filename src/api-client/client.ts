import type { ApiClientConfig, ApiResult } from './types.js';

export interface Me {
  id: string;
  email: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export interface Subproject {
  id: string;
  name: string;
  slug: string;
  git_remote_url?: string;
  existing?: boolean;
}

export interface DocVersion {
  version: number;
  unchanged: boolean;
}

export interface LatestDoc {
  branch: string;
  version: number;
  content: string;
  description: string;
  source_commit_sha: string;
  created_at: string;
}

export interface ProjectDoc {
  subproject_id: string;
  subproject_slug: string;
  subproject_name: string;
  git_remote_url: string;
  branch: string;
  version: number;
  description: string;
  content: string;
  source_commit_sha: string;
  updated_at: string;
}

export interface SharedFileVersion {
  path: string;
  version: number;
  unchanged: boolean;
}

export interface ProjectSharedFile {
  subproject_id: string;
  subproject_slug: string;
  path: string;
  branch: string;
  version: number;
  content: string;
  source_commit_sha: string;
  updated_at: string;
}

export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
    try {
      const response = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers: {
          ...(this.config.token ? { Authorization: `Bearer ${this.config.token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          data !== null && typeof data === 'object' && 'error' in data
            ? String(data.error)
            : `${response.status} ${response.statusText}`;
        return { ok: false, error: { message, code: String(response.status) } };
      }
      return { ok: true, data: data as T };
    } catch (error) {
      return {
        ok: false,
        error: {
          message: `could not reach PIT server at ${this.config.baseUrl} (${error instanceof Error ? error.message : String(error)})`,
          code: 'network',
        },
      };
    }
  }

  me(): Promise<ApiResult<Me>> {
    return this.request('GET', '/api/me');
  }

  createProject(name: string): Promise<ApiResult<Project>> {
    return this.request('POST', '/api/projects', { name });
  }

  listProjects(): Promise<ApiResult<Project[]>> {
    return this.request('GET', '/api/projects');
  }

  createSubproject(
    projectSlug: string,
    name: string,
    gitRemoteUrl: string,
  ): Promise<ApiResult<Subproject>> {
    return this.request('POST', `/api/projects/${projectSlug}/subprojects`, {
      name,
      git_remote_url: gitRemoteUrl,
    });
  }

  listSubprojects(projectSlug: string): Promise<ApiResult<Subproject[]>> {
    return this.request('GET', `/api/projects/${projectSlug}/subprojects`);
  }

  pushDoc(
    subprojectId: string,
    doc: {
      branch: string;
      content: string;
      description: string;
      source_commit_sha: string;
      git_user_name: string;
      git_user_email: string;
    },
  ): Promise<ApiResult<DocVersion>> {
    return this.request('POST', `/api/subprojects/${subprojectId}/docs`, doc);
  }

  getLatestDoc(subprojectId: string, branch: string): Promise<ApiResult<LatestDoc>> {
    return this.request(
      'GET',
      `/api/subprojects/${subprojectId}/docs/latest?branch=${encodeURIComponent(branch)}`,
    );
  }

  getProjectDocs(projectSlug: string, branch: string): Promise<ApiResult<ProjectDoc[]>> {
    return this.request(
      'GET',
      `/api/projects/${projectSlug}/docs?branch=${encodeURIComponent(branch)}`,
    );
  }

  pushSharedFile(
    subprojectId: string,
    file: { branch: string; path: string; content: string; source_commit_sha: string },
  ): Promise<ApiResult<SharedFileVersion>> {
    return this.request('POST', `/api/subprojects/${subprojectId}/files`, file);
  }

  getProjectFiles(projectSlug: string, branch: string): Promise<ApiResult<ProjectSharedFile[]>> {
    return this.request(
      'GET',
      `/api/projects/${projectSlug}/files?branch=${encodeURIComponent(branch)}`,
    );
  }
}
