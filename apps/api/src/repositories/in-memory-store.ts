import { randomUUID } from 'node:crypto';
import {
  deriveSessionStatusAfterRun,
  type CheckResult,
  type Message,
  type Repository,
  type Run,
  type RunnerCallbackPayload,
  type RunnerProgressPayload,
  type Session,
  type SessionFilter,
} from '@devpulse/shared';
import type { GithubRepoDescriptor } from '../services/github-client.js';
import type {
  CallbackCompletionResult,
  CreateSessionRecordInput,
  DataStore,
  SessionDetailRecord,
  UpdateSessionPatch,
  UpdateUserSettingsPatch,
  UpsertGithubUserInput,
  UserRecord,
} from './types.js';

/**
 * Implementación en memoria de `DataStore` con el mismo aislamiento multi-tenant
 * estricto por `userId` que `DrizzleDataStore`, orientada a pruebas rápidas de integración.
 */
export class InMemoryDataStore implements DataStore {
  private readonly usersMap = new Map<string, UserRecord>();
  private readonly installationsMap = new Map<
    string,
    { id: string; userId: string; installationId: string; accountLogin: string; accountType: string }
  >();
  private readonly reposMap = new Map<string, Repository>();
  private readonly sessionsMap = new Map<string, Session>();
  private readonly messagesList: Message[] = [];
  private readonly runsMap = new Map<string, Run>();
  private readonly checksList: CheckResult[] = [];

  async upsertUserFromGithub(input: UpsertGithubUserInput): Promise<UserRecord> {
    const now = new Date().toISOString();
    const existing = Array.from(this.usersMap.values()).find(
      (user) => user.githubUserId === input.githubUserId,
    );

    if (existing) {
      const updated: UserRecord = {
        ...existing,
        githubLogin: input.githubLogin,
        avatarUrl: input.avatarUrl,
        encryptedGithubToken: input.encryptedGithubToken,
        updatedAt: now,
      };
      this.usersMap.set(updated.id, updated);
      return updated;
    }

    const created: UserRecord = {
      id: randomUUID(),
      githubUserId: input.githubUserId,
      githubLogin: input.githubLogin,
      avatarUrl: input.avatarUrl,
      role: input.role,
      llmProvider: 'gemini',
      encryptedLlmKey: null,
      llmKeyLastFour: null,
      encryptedGithubToken: input.encryptedGithubToken,
      expoPushToken: null,
      createdAt: now,
      updatedAt: now,
    };
    this.usersMap.set(created.id, created);
    return created;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    return this.usersMap.get(userId) ?? null;
  }

  async updateUserSettings(userId: string, patch: UpdateUserSettingsPatch): Promise<UserRecord | null> {
    const existing = this.usersMap.get(userId);
    if (!existing) {
      return null;
    }
    const updated: UserRecord = {
      ...existing,
      expoPushToken: patch.expoPushToken !== undefined ? patch.expoPushToken : existing.expoPushToken,
      llmProvider: patch.llmProvider !== undefined ? patch.llmProvider : existing.llmProvider,
      encryptedLlmKey:
        patch.encryptedLlmKey !== undefined ? patch.encryptedLlmKey : existing.encryptedLlmKey,
      llmKeyLastFour:
        patch.llmKeyLastFour !== undefined ? patch.llmKeyLastFour : existing.llmKeyLastFour,
      updatedAt: new Date().toISOString(),
    };
    this.usersMap.set(userId, updated);
    return updated;
  }

  async upsertGithubInstallation(
    userId: string,
    input: { readonly installationId: string; readonly accountLogin: string; readonly accountType: string },
  ): Promise<{ readonly id: string; readonly installationId: string }> {
    const existing = Array.from(this.installationsMap.values()).find(
      (inst) => inst.installationId === input.installationId,
    );
    if (existing) {
      existing.accountLogin = input.accountLogin;
      existing.accountType = input.accountType;
      return { id: existing.id, installationId: existing.installationId };
    }
    const id = randomUUID();
    this.installationsMap.set(id, {
      id,
      userId,
      installationId: input.installationId,
      accountLogin: input.accountLogin,
      accountType: input.accountType,
    });
    return { id, installationId: input.installationId };
  }

  async listRepositories(userId: string): Promise<Repository[]> {
    return Array.from(this.reposMap.values())
      .filter((repo) => repo.userId === userId)
      .sort((a, b) => `${a.owner}/${a.name}`.localeCompare(`${b.owner}/${b.name}`));
  }

  async findRepositoryById(userId: string, repoId: string): Promise<Repository | null> {
    const repo = this.reposMap.get(repoId);
    if (!repo || repo.userId !== userId) {
      return null;
    }
    return repo;
  }

  async syncRepositories(
    userId: string,
    descriptors: readonly GithubRepoDescriptor[],
  ): Promise<Repository[]> {
    for (const descriptor of descriptors) {
      const existing = Array.from(this.reposMap.values()).find(
        (repo) => repo.userId === userId && repo.githubRepoId === descriptor.githubRepoId,
      );
      if (existing) {
        this.reposMap.set(existing.id, {
          ...existing,
          owner: descriptor.owner,
          name: descriptor.name,
          defaultBranch: descriptor.defaultBranch,
          workflowConfigured: descriptor.workflowConfigured,
        });
      } else {
        const id = randomUUID();
        this.reposMap.set(id, {
          id,
          userId,
          installationId: null,
          githubRepoId: descriptor.githubRepoId,
          owner: descriptor.owner,
          name: descriptor.name,
          defaultBranch: descriptor.defaultBranch,
          workflowConfigured: descriptor.workflowConfigured,
          enabled: true,
          createdAt: new Date().toISOString(),
        });
      }
    }
    return this.listRepositories(userId);
  }

  async listSessions(
    userId: string,
    filter: SessionFilter,
    repositoryId?: string,
  ): Promise<Session[]> {
    return Array.from(this.sessionsMap.values())
      .filter((session) => {
        if (session.userId !== userId) {
          return false;
        }
        if (repositoryId && session.repositoryId !== repositoryId) {
          return false;
        }
        switch (filter) {
          case 'running':
            return session.status === 'running';
          case 'review':
            return session.status === 'ready_for_review';
          case 'error':
            return session.status === 'needs_fix';
          case 'pr_open':
            return session.status === 'pr_open';
          case 'all':
            return true;
        }
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async createSession(userId: string, input: CreateSessionRecordInput): Promise<Session> {
    const now = new Date().toISOString();
    const session: Session = {
      id: randomUUID(),
      userId,
      repositoryId: input.repositoryId,
      title: input.title,
      baseBranch: input.baseBranch,
      workBranch: input.workBranch,
      status: input.status,
      prNumber: null,
      prUrl: null,
      rollingSummary: null,
      llmModel: input.llmModel ?? null,
      reasoningEffort: input.reasoningEffort ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.sessionsMap.set(session.id, session);
    return session;
  }

  async findSessionById(userId: string, sessionId: string): Promise<Session | null> {
    const session = this.sessionsMap.get(sessionId);
    if (!session || session.userId !== userId) {
      return null;
    }
    return session;
  }

  async getSessionDetail(userId: string, sessionId: string): Promise<SessionDetailRecord | null> {
    const session = await this.findSessionById(userId, sessionId);
    if (!session) {
      return null;
    }
    const repository = await this.findRepositoryById(userId, session.repositoryId);
    if (!repository) {
      return null;
    }

    const sessionMessages = this.messagesList
      .filter((msg) => msg.sessionId === session.id)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const sessionRuns = Array.from(this.runsMap.values())
      .filter((run) => run.sessionId === session.id)
      .sort((a, b) => Date.parse(a.startedAt ?? '0') - Date.parse(b.startedAt ?? '0'))
      .map((run) => ({
        ...run,
        checks: this.checksList.filter((check) => check.runId === run.id),
      }));

    return {
      session,
      repository,
      messages: sessionMessages,
      runs: sessionRuns,
    };
  }

  async updateSession(
    userId: string,
    sessionId: string,
    patch: UpdateSessionPatch,
  ): Promise<Session | null> {
    const existing = await this.findSessionById(userId, sessionId);
    if (!existing) {
      return null;
    }
    const updated: Session = {
      ...existing,
      status: patch.status !== undefined ? patch.status : existing.status,
      prNumber: patch.prNumber !== undefined ? patch.prNumber : existing.prNumber,
      prUrl: patch.prUrl !== undefined ? patch.prUrl : existing.prUrl,
      rollingSummary:
        patch.rollingSummary !== undefined ? patch.rollingSummary : existing.rollingSummary,
      llmModel: patch.llmModel !== undefined ? patch.llmModel : existing.llmModel,
      reasoningEffort:
        patch.reasoningEffort !== undefined ? patch.reasoningEffort : existing.reasoningEffort,
      updatedAt: new Date().toISOString(),
    };
    this.sessionsMap.set(sessionId, updated);
    return updated;
  }

  async addMessage(
    sessionId: string,
    input: { readonly role: 'user' | 'agent' | 'system'; readonly content: string; readonly inputMode: 'text' | 'voice' },
  ): Promise<Message> {
    const message: Message = {
      id: randomUUID(),
      sessionId,
      role: input.role,
      content: input.content,
      inputMode: input.inputMode,
      createdAt: new Date().toISOString(),
    };
    this.messagesList.push(message);
    return message;
  }

  async createRun(
    sessionId: string,
    input: { readonly messageId: string | null; readonly status?: 'queued' | 'running' },
  ): Promise<Run> {
    const run: Run = {
      id: randomUUID(),
      sessionId,
      messageId: input.messageId,
      ghRunId: null,
      status: input.status ?? 'queued',
      commitSha: null,
      filesChangedCount: 0,
      additions: 0,
      deletions: 0,
      summary: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      progressLog: [],
    };
    this.runsMap.set(run.id, run);
    return run;
  }

  async findRunWithChecks(
    userId: string,
    sessionId: string,
    runId: string,
  ): Promise<{ readonly run: Run; readonly checks: readonly CheckResult[] } | null> {
    const session = await this.findSessionById(userId, sessionId);
    if (!session) {
      return null;
    }
    const run = this.runsMap.get(runId);
    if (!run || run.sessionId !== session.id) {
      return null;
    }
    return {
      run,
      checks: this.checksList.filter((check) => check.runId === run.id),
    };
  }

  async getRunnerContextSource(sessionId: string, runId: string) {
    const session = this.sessionsMap.get(sessionId);
    if (!session) {
      return null;
    }
    const run = this.runsMap.get(runId);
    if (!run || run.sessionId !== sessionId) {
      return null;
    }
    const repository = this.reposMap.get(session.repositoryId);
    const user = this.usersMap.get(session.userId);
    if (!repository || !user) {
      return null;
    }

    const sessionMessages = this.messagesList
      .filter((msg) => msg.sessionId === sessionId)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const previousRun = Array.from(this.runsMap.values())
      .filter((r) => r.sessionId === sessionId && r.id !== runId)
      .sort((a, b) => Date.parse(b.startedAt ?? '0') - Date.parse(a.startedAt ?? '0'))[0];

    const lastRunChecks = previousRun
      ? this.checksList.filter((check) => check.runId === previousRun.id)
      : [];

    return {
      session,
      repository,
      user,
      messages: sessionMessages,
      lastRunChecks,
    };
  }

  async appendRunProgress(payload: RunnerProgressPayload): Promise<boolean> {
    const run = this.runsMap.get(payload.runId);
    if (!run || run.sessionId !== payload.sessionId) {
      return false;
    }
    const nextEvents = [...(run.progressLog ?? []), payload.event].slice(-40);
    this.runsMap.set(run.id, {
      ...run,
      progressLog: nextEvents,
      status: run.status === 'queued' ? 'running' : run.status,
      ghRunId: payload.ghRunId ?? run.ghRunId,
    });
    return true;
  }

  async completeRunFromCallback(
    payload: RunnerCallbackPayload,
  ): Promise<CallbackCompletionResult | null> {
    const session = this.sessionsMap.get(payload.sessionId);
    if (!session) {
      return null;
    }
    const run = this.runsMap.get(payload.runId);
    if (!run || run.sessionId !== session.id) {
      return null;
    }

    const updatedRun: Run = {
      ...run,
      ghRunId: payload.ghRunId,
      status: payload.status,
      commitSha: payload.commitSha,
      filesChangedCount: payload.filesChangedCount,
      additions: payload.additions,
      deletions: payload.deletions,
      summary: payload.summary,
      finishedAt: payload.finishedAt,
    };
    this.runsMap.set(updatedRun.id, updatedRun);

    // Reemplaza checks previos de este run si hubiera un reintento idempotente
    for (let i = this.checksList.length - 1; i >= 0; i -= 1) {
      if (this.checksList[i]?.runId === updatedRun.id) {
        this.checksList.splice(i, 1);
      }
    }

    const insertedChecks: CheckResult[] = payload.checks.map((check) => {
      const record: CheckResult = {
        id: randomUUID(),
        runId: updatedRun.id,
        name: check.name,
        status: check.status,
        errorExcerpt: check.errorExcerpt,
        logUrl: check.logUrl,
        createdAt: new Date().toISOString(),
      };
      this.checksList.push(record);
      return record;
    });

    await this.addMessage(session.id, {
      role: 'agent',
      content: payload.summary,
      inputMode: 'text',
    });

    const nextStatus = deriveSessionStatusAfterRun(
      payload.status,
      payload.checks,
      session.prNumber !== null,
    );

    const updatedSession: Session = {
      ...session,
      status: nextStatus,
      rollingSummary: payload.rollingSummary ?? session.rollingSummary,
      updatedAt: new Date().toISOString(),
    };
    this.sessionsMap.set(session.id, updatedSession);

    const repository = this.reposMap.get(session.repositoryId);
    const user = this.usersMap.get(session.userId);
    if (!repository || !user) {
      return null;
    }

    return {
      session: updatedSession,
      repository,
      user,
      run: updatedRun,
      checks: insertedChecks,
    };
  }
}
