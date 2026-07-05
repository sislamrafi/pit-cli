export interface ApiClientConfig {
  baseUrl: string;
  token?: string;
}

export interface ApiError {
  message: string;
  code?: string;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: ApiError;
}
