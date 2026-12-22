import type {
  CheckResult,
  InputMode,
  LlmProviderName,
  Message,
  MessageRole,
  ReasoningEffort,
  Repository,
  Run,
  RunnerCallbackPayload,
  RunnerProgressPayload,
  Session,
  SessionFilter,
  SessionStatus,
  UserProfile,
  UserRole,
} from '@devpulse/shared';
import type { GithubRepoDescriptor } from '../services/github-client.js';

export interface UserRecord {
  readonly id: string;
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly avatarUrl: string | null;
  readonly role: UserRole;
  readonly llmProvider: LlmProviderName;
  readonly encryptedLlmKey: string | null;
  readonly llmKeyLastFour: string | null;
  readonly encryptedGithubToken: string | null;
  readonly expoPushToken: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function toUserProfile(user: UserRecord): UserProfile {
  return {
    id: user.id,
    githubUserId: user.githubUserId,
    githubLogin: user.githubLogin,
    avatarUrl: user.avatarUrl,
    role: user.role,
    llmProvider: user.llmProvider,
    llmKeyConfigured: user.encryptedLlmKey !== null,
    llmKeyLastFour: user.llmKeyLastFour,
    expoPushEnabled: user.expoPushToken !== null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export interface SessionDetailRecord {
  readonly session: Session;
  readonly repository: Repository;
  readonly messages: readonly Message[];
  readonly runs: readonly (Run & { readonly checks: readonly CheckResult[] })[];
}

export interface CallbackCompletionResult {
  readonly session: Session;
  readonly repository: Repository;
  readonly user: UserRecord;
  readonly run: Run;
  readonly checks: readonly CheckResult[];
}

export interface UpsertGithubUserInput {
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly avatarUrl: string | null;
  readonly role: UserRole;
  readonly encryptedGithubToken: string;
}

export interface UpdateUserSettingsPatch {
  readonly expoPushToken?: string | null;
  readonly llmProvider?: LlmProviderName;
  readonly encryptedLlmKey?: string | null;
  readonly llmKeyLastFour?: string | null;
}

export interface CreateSessionRecordInput {
  readonly repositoryId: string;
  readonly title: string;
  readonly baseBranch: string;
  readonly workBranch: string;
  readonly status: SessionStatus;
  readonly llmModel?: string | null;
  readonly reasoningEffort?: ReasoningEffort | null;
}

export interface UpdateSessionPatch {
  readonly status?: SessionStatus;
  readonly prNumber?: number | null;
  readonly prUrl?: string | null;
  readonly rollingSummary?: string | null;
  readonly llmModel?: string | null;
  readonly reasoningEffort?: ReasoningEffort | null;
}

export interface DataStore {
  upsertUserFromGithub(input: UpsertGithubUserInput): Promise<UserRecord>;
  findUserById(userId: string): Promise<UserRecord | null>;
  updateUserSettings(userId: string, patch: UpdateUserSettingsPatch): Promise<UserRecord | null>;

  upsertGithubInstallation(
    userId: string,
    input: { readonly installationId: string; readonly accountLogin: string; readonly accountType: string },
  ): Promise<{ readonly id: string; readonly installationId: string }>;

  listRepositories(userId: string): Promise<Repository[]>;
  findRepositoryById(userId: string, repoId: string): Promise<Repository | null>;
  syncRepositories(userId: string, descriptors: readonly GithubRepoDescriptor[]): Promise<Repository[]>;

  listSessions(userId: string, filter: SessionFilter, repositoryId?: string): Promise<Session[]>;
  createSession(userId: string, input: CreateSessionRecordInput): Promise<Session>;
  findSessionById(userId: string, sessionId: string): Promise<Session | null>;
  getSessionDetail(userId: string, sessionId: string): Promise<SessionDetailRecord | null>;
  updateSession(userId: string, sessionId: string, patch: UpdateSessionPatch): Promise<Session | null>;

  addMessage(
    sessionId: string,
    input: { readonly role: MessageRole; readonly content: string; readonly inputMode: InputMode },
  ): Promise<Message>;

  createRun(
    sessionId: string,
    input: { readonly messageId: string | null; readonly status?: 'queued' | 'running' },
  ): Promise<Run>;

  findRunWithChecks(
    userId: string,
    sessionId: string,
    runId: string,
  ): Promise<{ readonly run: Run; readonly checks: readonly CheckResult[] } | null>;

  /** Uso exclusivo del endpoint HMAC-autenticado del runner en GitHub Actions. */
  getRunnerContextSource(
    sessionId: string,
    runId: string,
  ): Promise<{
    readonly session: Session;
    readonly repository: Repository;
    readonly user: UserRecord;
    readonly messages: readonly Message[];
    readonly lastRunChecks: readonly CheckResult[];
  } | null>;

  appendRunProgress(payload: RunnerProgressPayload): Promise<boolean>;

  completeRunFromCallback(payload: RunnerCallbackPayload): Promise<CallbackCompletionResult | null>;
}
