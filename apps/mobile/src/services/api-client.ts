import type {
  CheckResult,
  CreateMessageRequest,
  CreatePrRequest,
  CreateSessionRequest,
  MergePrRequest,
  Message,
  PrComment,
  Repository,
  Run,
  Session,
  SessionDiffResponse,
  SessionFilter,
  UpdateSettingsRequest,
  UserProfile,
} from '@devpulse/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiHealthResponse {
  readonly status: 'ok';
  readonly service: string;
  readonly defaultLlmProvider: string;
  readonly defaultLlmModel: string;
  readonly preserveBranchesPolicy: boolean;
  readonly timestamp: string;
}

export interface ApiAuthResponse {
  readonly token: string;
  readonly user: UserProfile;
}

export interface ApiBranchDescriptor {
  readonly name: string;
  readonly sha: string;
  readonly protected: boolean;
}

export interface ApiSessionDetailResponse {
  readonly session: Session;
  readonly repository: Repository;
  readonly messages: readonly Message[];
  readonly runs: readonly (Run & { readonly checks: readonly CheckResult[] })[];
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface DevPulseApiClientOptions {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchFn?: FetchLike;
}

export class DevPulseApiClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;
  private readonly fetchFn: FetchLike;

  constructor(options: DevPulseApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getToken = options.getToken;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  }

  private async request<T>(
    path: string,
    init: {
      readonly method?: 'GET' | 'POST' | 'PATCH';
      readonly body?: unknown;
      readonly auth?: boolean;
    } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (init.auth !== false) {
      const token = this.getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Error de red';
      throw new ApiError(0, 'network_error', `No se pudo conectar con el servidor (${detail}).`);
    }

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const errObj =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const code = typeof errObj.error === 'string' ? errObj.error : `http_${response.status}`;
      const message =
        typeof errObj.message === 'string'
          ? errObj.message
          : `Error HTTP ${response.status} al comunicarse con DevPulse API.`;
      throw new ApiError(response.status, code, message);
    }

    return parsed as T;
  }

  health(): Promise<ApiHealthResponse> {
    return this.request<ApiHealthResponse>('/health', { auth: false });
  }

  exchangeGithubCode(code: string, redirectUri?: string): Promise<ApiAuthResponse> {
    return this.request<ApiAuthResponse>('/auth/github', {
      method: 'POST',
      auth: false,
      body: { code, ...(redirectUri ? { redirectUri } : {}) },
    });
  }

  getMe(): Promise<{ readonly user: UserProfile }> {
    return this.request<{ readonly user: UserProfile }>('/me');
  }

  updateSettings(payload: UpdateSettingsRequest): Promise<{ readonly user: UserProfile }> {
    return this.request<{ readonly user: UserProfile }>('/me/settings', {
      method: 'PATCH',
      body: payload,
    });
  }

  listRepos(): Promise<{ readonly repositories: readonly Repository[] }> {
    return this.request<{ readonly repositories: readonly Repository[] }>('/repos');
  }

  syncRepos(): Promise<{
    readonly syncedCount: number;
    readonly repositories: readonly Repository[];
  }> {
    return this.request('/repos/sync', { method: 'POST' });
  }

  listBranches(repoId: string): Promise<{
    readonly repositoryId: string;
    readonly defaultBranch: string;
    readonly branches: readonly ApiBranchDescriptor[];
  }> {
    return this.request(`/repos/${encodeURIComponent(repoId)}/branches`);
  }

  listSessions(
    filter: SessionFilter = 'all',
    repositoryId?: string,
  ): Promise<{ readonly sessions: readonly Session[] }> {
    const params = new URLSearchParams({ filter });
    if (repositoryId) {
      params.set('repositoryId', repositoryId);
    }
    return this.request(`/sessions?${params.toString()}`);
  }

  createSession(payload: CreateSessionRequest): Promise<{
    readonly session: Session;
    readonly initialMessage?: Message;
    readonly initialRun?: Run;
  }> {
    return this.request('/sessions', {
      method: 'POST',
      body: payload,
    });
  }

  getSessionDetail(sessionId: string): Promise<ApiSessionDetailResponse> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}`);
  }

  sendMessage(
    sessionId: string,
    payload: CreateMessageRequest,
  ): Promise<{ readonly session: Session; readonly message: Message; readonly run: Run }> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: payload,
    });
  }

  getSessionDiff(sessionId: string): Promise<SessionDiffResponse> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/diff`);
  }

  getRunLogs(
    sessionId: string,
    runId: string,
  ): Promise<{ readonly run: Run; readonly checks: readonly CheckResult[] }> {
    return this.request(
      `/sessions/${encodeURIComponent(sessionId)}/runs/${encodeURIComponent(runId)}/logs`,
    );
  }

  createPr(
    sessionId: string,
    payload: CreatePrRequest = {},
  ): Promise<{ readonly session: Session; readonly prNumber: number; readonly prUrl: string }> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/pr`, {
      method: 'POST',
      body: payload,
    });
  }

  listPrComments(
    sessionId: string,
  ): Promise<{ readonly prNumber: number; readonly comments: readonly PrComment[] }> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/pr/comments`);
  }

  mergePr(
    sessionId: string,
    payload: MergePrRequest = { mergeMethod: 'squash' },
  ): Promise<{
    readonly session: Session;
    readonly merged: boolean;
    readonly sha: string | null;
    readonly branchPreserved: true;
  }> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/pr/merge`, {
      method: 'POST',
      body: payload,
    });
  }

  closeSession(
    sessionId: string,
  ): Promise<{ readonly session: Session; readonly branchPreserved: true }> {
    return this.request(`/sessions/${encodeURIComponent(sessionId)}/close`, {
      method: 'POST',
    });
  }
}
