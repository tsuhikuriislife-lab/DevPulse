import {
  ReasoningEffortSchema,
  RunActivityEventSchema,
  deriveSessionStatusAfterRun,
  type CheckResult,
  type Message,
  type Repository,
  type Run,
  type RunActivityEvent,
  type RunnerCallbackPayload,
  type RunnerProgressPayload,
  type Session,
  type SessionFilter,
  type SessionStatus,
} from '@devpulse/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DatabaseClient } from '../db/index.js';
import {
  checkResults,
  githubInstallations,
  messages,
  repositories,
  runs,
  sessions,
  users,
} from '../db/schema.js';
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

function mapUserRow(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
    githubUserId: row.githubUserId,
    githubLogin: row.githubLogin,
    avatarUrl: row.avatarUrl,
    role: row.role,
    llmProvider: row.llmProvider,
    encryptedLlmKey: row.encryptedLlmKey,
    llmKeyLastFour: row.llmKeyLastFour,
    encryptedGithubToken: row.encryptedGithubToken,
    expoPushToken: row.expoPushToken,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRepoRow(row: typeof repositories.$inferSelect): Repository {
  return {
    id: row.id,
    userId: row.userId,
    installationId: row.installationId,
    githubRepoId: row.githubRepoId,
    owner: row.owner,
    name: row.name,
    defaultBranch: row.defaultBranch,
    workflowConfigured: row.workflowConfigured,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapSessionRow(row: typeof sessions.$inferSelect): Session {
  const parsedEffort = row.reasoningEffort
    ? ReasoningEffortSchema.safeParse(row.reasoningEffort)
    : null;
  return {
    id: row.id,
    userId: row.userId,
    repositoryId: row.repositoryId,
    title: row.title,
    baseBranch: row.baseBranch,
    workBranch: row.workBranch,
    status: row.status,
    prNumber: row.prNumber,
    prUrl: row.prUrl,
    rollingSummary: row.rollingSummary,
    llmModel: row.llmModel ?? null,
    reasoningEffort: parsedEffort?.success ? parsedEffort.data : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapMessageRow(row: typeof messages.$inferSelect): Message {
  return {
    id: row.id,
    sessionId: row.sessionId,
    role: row.role,
    content: row.content,
    inputMode: row.inputMode,
    createdAt: row.createdAt.toISOString(),
  };
}

function parseProgressLog(raw: string | null): RunActivityEvent[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const items: RunActivityEvent[] = [];
    for (const entry of parsed) {
      const checked = RunActivityEventSchema.safeParse(entry);
      if (checked.success) {
        items.push(checked.data);
      }
    }
    return items;
  } catch {
    return [];
  }
}

function mapRunRow(row: typeof runs.$inferSelect): Run {
  return {
    id: row.id,
    sessionId: row.sessionId,
    messageId: row.messageId,
    ghRunId: row.ghRunId,
    status: row.status,
    commitSha: row.commitSha,
    filesChangedCount: row.filesChangedCount,
    additions: row.additions,
    deletions: row.deletions,
    summary: row.summary,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    progressLog: parseProgressLog(row.progressLog),
  };
}

function mapCheckRow(row: typeof checkResults.$inferSelect): CheckResult {
  return {
    id: row.id,
    runId: row.runId,
    name: row.name,
    status: row.status,
    errorExcerpt: row.errorExcerpt,
    logUrl: row.logUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

function filterToSessionStatus(filter: SessionFilter): SessionStatus | null {
  switch (filter) {
    case 'running':
      return 'running';
    case 'review':
      return 'ready_for_review';
    case 'error':
      return 'needs_fix';
    case 'pr_open':
      return 'pr_open';
    case 'all':
      return null;
  }
}

export class DrizzleDataStore implements DataStore {
  constructor(private readonly db: DatabaseClient) {}

  async upsertUserFromGithub(input: UpsertGithubUserInput): Promise<UserRecord> {
    const now = new Date();
    const [row] = await this.db
      .insert(users)
      .values({
        githubUserId: input.githubUserId,
        githubLogin: input.githubLogin,
        avatarUrl: input.avatarUrl,
        role: input.role,
        encryptedGithubToken: input.encryptedGithubToken,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.githubUserId,
        set: {
          githubLogin: input.githubLogin,
          avatarUrl: input.avatarUrl,
          encryptedGithubToken: input.encryptedGithubToken,
          updatedAt: now,
        },
      })
      .returning();

    if (!row) {
      throw new Error('No se pudo persistir el usuario autenticado.');
    }
    return mapUserRow(row);
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ? mapUserRow(row) : null;
  }

  async updateUserSettings(userId: string, patch: UpdateUserSettingsPatch): Promise<UserRecord | null> {
    const updateValues: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.expoPushToken !== undefined) {
      updateValues.expoPushToken = patch.expoPushToken;
    }
    if (patch.llmProvider !== undefined) {
      updateValues.llmProvider = patch.llmProvider;
    }
    if (patch.encryptedLlmKey !== undefined) {
      updateValues.encryptedLlmKey = patch.encryptedLlmKey;
    }
    if (patch.llmKeyLastFour !== undefined) {
      updateValues.llmKeyLastFour = patch.llmKeyLastFour;
    }

    const [row] = await this.db
      .update(users)
      .set(updateValues)
      .where(eq(users.id, userId))
      .returning();

    return row ? mapUserRow(row) : null;
  }

  async upsertGithubInstallation(
    userId: string,
    input: { readonly installationId: string; readonly accountLogin: string; readonly accountType: string },
  ): Promise<{ readonly id: string; readonly installationId: string }> {
    const [row] = await this.db
      .insert(githubInstallations)
      .values({
        userId,
        installationId: input.installationId,
        accountLogin: input.accountLogin,
        accountType: input.accountType,
      })
      .onConflictDoUpdate({
        target: githubInstallations.installationId,
        set: {
          accountLogin: input.accountLogin,
          accountType: input.accountType,
        },
      })
      .returning();

    if (!row) {
      throw new Error('No se pudo registrar la instalación de GitHub App.');
    }

    return { id: row.id, installationId: row.installationId };
  }

  async listRepositories(userId: string): Promise<Repository[]> {
    const rows = await this.db
      .select()
      .from(repositories)
      .where(eq(repositories.userId, userId))
      .orderBy(asc(repositories.owner), asc(repositories.name));

    return rows.map(mapRepoRow);
  }

  async findRepositoryById(userId: string, repoId: string): Promise<Repository | null> {
    const [row] = await this.db
      .select()
      .from(repositories)
      .where(and(eq(repositories.id, repoId), eq(repositories.userId, userId)))
      .limit(1);

    return row ? mapRepoRow(row) : null;
  }

  async syncRepositories(
    userId: string,
    descriptors: readonly GithubRepoDescriptor[],
  ): Promise<Repository[]> {
    for (const descriptor of descriptors) {
      await this.db
        .insert(repositories)
        .values({
          userId,
          githubRepoId: descriptor.githubRepoId,
          owner: descriptor.owner,
          name: descriptor.name,
          defaultBranch: descriptor.defaultBranch,
          workflowConfigured: descriptor.workflowConfigured,
          enabled: true,
        })
        .onConflictDoUpdate({
          target: [repositories.userId, repositories.githubRepoId],
          set: {
            owner: descriptor.owner,
            name: descriptor.name,
            defaultBranch: descriptor.defaultBranch,
            workflowConfigured: descriptor.workflowConfigured,
          },
        });
    }

    return this.listRepositories(userId);
  }

  async listSessions(
    userId: string,
    filter: SessionFilter,
    repositoryId?: string,
  ): Promise<Session[]> {
    const conditions = [eq(sessions.userId, userId)];
    const status = filterToSessionStatus(filter);
    if (status) {
      conditions.push(eq(sessions.status, status));
    }
    if (repositoryId) {
      conditions.push(eq(sessions.repositoryId, repositoryId));
    }

    const rows = await this.db
      .select()
      .from(sessions)
      .where(and(...conditions))
      .orderBy(desc(sessions.updatedAt));

    return rows.map(mapSessionRow);
  }

  async createSession(userId: string, input: CreateSessionRecordInput): Promise<Session> {
    const [row] = await this.db
      .insert(sessions)
      .values({
        userId,
        repositoryId: input.repositoryId,
        title: input.title,
        baseBranch: input.baseBranch,
        workBranch: input.workBranch,
        status: input.status,
        llmModel: input.llmModel ?? null,
        reasoningEffort: input.reasoningEffort ?? null,
      })
      .returning();

    if (!row) {
      throw new Error('No se pudo crear la sesión.');
    }
    return mapSessionRow(row);
  }

  async findSessionById(userId: string, sessionId: string): Promise<Session | null> {
    const [row] = await this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
      .limit(1);

    return row ? mapSessionRow(row) : null;
  }

  async getSessionDetail(userId: string, sessionId: string): Promise<SessionDetailRecord | null> {
    const session = await this.findSessionById(userId, sessionId);
    if (!session) {
      return null;
    }

    const repo = await this.findRepositoryById(userId, session.repositoryId);
    if (!repo) {
      return null;
    }

    const [messageRows, runRows] = await Promise.all([
      this.db
        .select()
        .from(messages)
        .where(eq(messages.sessionId, session.id))
        .orderBy(asc(messages.createdAt)),
      this.db
        .select()
        .from(runs)
        .where(eq(runs.sessionId, session.id))
        .orderBy(asc(runs.startedAt)),
    ]);

    const runIds = runRows.map((run) => run.id);
    const checkRows =
      runIds.length > 0
        ? await this.db.select().from(checkResults).where(inArray(checkResults.runId, runIds))
        : [];

    const checksByRunId = new Map<string, CheckResult[]>();
    for (const check of checkRows) {
      const mapped = mapCheckRow(check);
      const list = checksByRunId.get(mapped.runId) ?? [];
      list.push(mapped);
      checksByRunId.set(mapped.runId, list);
    }

    return {
      session,
      repository: repo,
      messages: messageRows.map(mapMessageRow),
      runs: runRows.map((run) => ({
        ...mapRunRow(run),
        checks: checksByRunId.get(run.id) ?? [],
      })),
    };
  }

  async updateSession(
    userId: string,
    sessionId: string,
    patch: UpdateSessionPatch,
  ): Promise<Session | null> {
    const updateValues: Partial<typeof sessions.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.status !== undefined) {
      updateValues.status = patch.status;
    }
    if (patch.prNumber !== undefined) {
      updateValues.prNumber = patch.prNumber;
    }
    if (patch.prUrl !== undefined) {
      updateValues.prUrl = patch.prUrl;
    }
    if (patch.rollingSummary !== undefined) {
      updateValues.rollingSummary = patch.rollingSummary;
    }
    if (patch.llmModel !== undefined) {
      updateValues.llmModel = patch.llmModel;
    }
    if (patch.reasoningEffort !== undefined) {
      updateValues.reasoningEffort = patch.reasoningEffort;
    }

    const [row] = await this.db
      .update(sessions)
      .set(updateValues)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
      .returning();

    return row ? mapSessionRow(row) : null;
  }

  async addMessage(
    sessionId: string,
    input: { readonly role: 'user' | 'agent' | 'system'; readonly content: string; readonly inputMode: 'text' | 'voice' },
  ): Promise<Message> {
    const [row] = await this.db
      .insert(messages)
      .values({
        sessionId,
        role: input.role,
        content: input.content,
        inputMode: input.inputMode,
      })
      .returning();

    if (!row) {
      throw new Error('No se pudo guardar el mensaje.');
    }
    return mapMessageRow(row);
  }

  async createRun(
    sessionId: string,
    input: { readonly messageId: string | null; readonly status?: 'queued' | 'running' },
  ): Promise<Run> {
    const [row] = await this.db
      .insert(runs)
      .values({
        sessionId,
        messageId: input.messageId,
        status: input.status ?? 'queued',
        startedAt: new Date(),
      })
      .returning();

    if (!row) {
      throw new Error('No se pudo registrar la ejecución del agente.');
    }
    return mapRunRow(row);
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

    const [runRow] = await this.db
      .select()
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.sessionId, session.id)))
      .limit(1);

    if (!runRow) {
      return null;
    }

    const checkRows = await this.db
      .select()
      .from(checkResults)
      .where(eq(checkResults.runId, runRow.id))
      .orderBy(asc(checkResults.createdAt));

    return {
      run: mapRunRow(runRow),
      checks: checkRows.map(mapCheckRow),
    };
  }

  async getRunnerContextSource(sessionId: string, runId: string) {
    const [sessionRow] = await this.db
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);

    if (!sessionRow) {
      return null;
    }

    const [runRow] = await this.db
      .select()
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.sessionId, sessionId)))
      .limit(1);

    if (!runRow) {
      return null;
    }

    const [repoRow] = await this.db
      .select()
      .from(repositories)
      .where(eq(repositories.id, sessionRow.repositoryId))
      .limit(1);

    const [userRow] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, sessionRow.userId))
      .limit(1);

    if (!repoRow || !userRow) {
      return null;
    }

    const [messageRows, previousRuns] = await Promise.all([
      this.db
        .select()
        .from(messages)
        .where(eq(messages.sessionId, sessionRow.id))
        .orderBy(asc(messages.createdAt)),
      this.db
        .select()
        .from(runs)
        .where(eq(runs.sessionId, sessionRow.id))
        .orderBy(desc(runs.startedAt))
        .limit(2),
    ]);

    const prevRun = previousRuns.find((r) => r.id !== runId);
    const prevCheckRows = prevRun
      ? await this.db.select().from(checkResults).where(eq(checkResults.runId, prevRun.id))
      : [];

    return {
      session: mapSessionRow(sessionRow),
      repository: mapRepoRow(repoRow),
      user: mapUserRow(userRow),
      messages: messageRows.map(mapMessageRow),
      lastRunChecks: prevCheckRows.map(mapCheckRow),
    };
  }

  async appendRunProgress(payload: RunnerProgressPayload): Promise<boolean> {
    const [runRow] = await this.db
      .select()
      .from(runs)
      .where(and(eq(runs.id, payload.runId), eq(runs.sessionId, payload.sessionId)))
      .limit(1);

    if (!runRow) {
      return false;
    }

    const nextEvents = [...parseProgressLog(runRow.progressLog), payload.event].slice(-40);
    await this.db
      .update(runs)
      .set({
        progressLog: JSON.stringify(nextEvents),
        status: runRow.status === 'queued' ? 'running' : runRow.status,
        ghRunId: payload.ghRunId ?? runRow.ghRunId,
      })
      .where(eq(runs.id, runRow.id));

    return true;
  }

  async completeRunFromCallback(
    payload: RunnerCallbackPayload,
  ): Promise<CallbackCompletionResult | null> {
    return this.db.transaction(async (tx) => {
      const [sessionRow] = await tx
        .select()
        .from(sessions)
        .where(eq(sessions.id, payload.sessionId))
        .limit(1);

      if (!sessionRow) {
        return null;
      }

      const [runRow] = await tx
        .update(runs)
        .set({
          ghRunId: payload.ghRunId,
          status: payload.status,
          commitSha: payload.commitSha,
          filesChangedCount: payload.filesChangedCount,
          additions: payload.additions,
          deletions: payload.deletions,
          summary: payload.summary,
          finishedAt: new Date(payload.finishedAt),
        })
        .where(and(eq(runs.id, payload.runId), eq(runs.sessionId, payload.sessionId)))
        .returning();

      if (!runRow) {
        return null;
      }

      await tx.delete(checkResults).where(eq(checkResults.runId, runRow.id));

      const insertedChecks: CheckResult[] = [];
      if (payload.checks.length > 0) {
        const rows = await tx
          .insert(checkResults)
          .values(
            payload.checks.map((check) => ({
              runId: runRow.id,
              name: check.name,
              status: check.status,
              errorExcerpt: check.errorExcerpt,
              logUrl: check.logUrl,
            })),
          )
          .returning();
        for (const row of rows) {
          insertedChecks.push(mapCheckRow(row));
        }
      }

      await tx.insert(messages).values({
        sessionId: sessionRow.id,
        role: 'agent',
        content: payload.summary,
        inputMode: 'text',
      });

      const nextStatus = deriveSessionStatusAfterRun(
        payload.status,
        payload.checks,
        sessionRow.prNumber !== null,
      );

      const [updatedSessionRow] = await tx
        .update(sessions)
        .set({
          status: nextStatus,
          rollingSummary: payload.rollingSummary ?? sessionRow.rollingSummary,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionRow.id))
        .returning();

      const [repoRow] = await tx
        .select()
        .from(repositories)
        .where(eq(repositories.id, sessionRow.repositoryId))
        .limit(1);

      const [userRow] = await tx
        .select()
        .from(users)
        .where(eq(users.id, sessionRow.userId))
        .limit(1);

      if (!updatedSessionRow || !repoRow || !userRow) {
        return null;
      }

      return {
        session: mapSessionRow(updatedSessionRow),
        repository: mapRepoRow(repoRow),
        user: mapUserRow(userRow),
        run: mapRunRow(runRow),
        checks: insertedChecks,
      };
    });
  }
}
