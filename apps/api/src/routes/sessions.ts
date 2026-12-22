import {
  CreateMessageRequestSchema,
  CreatePrRequestSchema,
  CreateSessionRequestSchema,
  ListSessionsQuerySchema,
  MergePrRequestSchema,
  PRESERVE_BRANCH_AFTER_MERGE,
  canTransitionSessionStatus,
  validateWorkBranchName,
} from '@devpulse/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { HttpError } from '../errors/http-error.js';
import {
  createRequireAuth,
  getAuthenticatedUserId,
  requireUserWithGithubToken,
} from '../plugins/auth.js';
import type { DataStore } from '../repositories/types.js';
import { buildRunnerContextPackage } from '../services/context-builder.js';
import type { GithubClient } from '../services/github-client.js';

export interface SessionsRoutesDeps {
  readonly env: AppEnv;
  readonly store: DataStore;
  readonly githubClient: GithubClient;
}

const SessionIdParamsSchema = z.object({
  id: z.uuid(),
});

const RunLogsParamsSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
});

function buildDefaultSessionTitle(workBranch: string, initialPrompt?: string): string {
  if (initialPrompt && initialPrompt.trim().length > 0) {
    const clean = initialPrompt.trim().replace(/\s+/g, ' ');
    return clean.length > 72 ? `${clean.slice(0, 71)}…` : clean;
  }
  return workBranch;
}

export async function registerSessionsRoutes(
  app: FastifyInstance,
  deps: SessionsRoutesDeps,
): Promise<void> {
  const requireAuth = createRequireAuth(deps.env);

  app.get('/sessions', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const query = ListSessionsQuerySchema.parse(request.query);
    const sessions = await deps.store.listSessions(userId, query.filter, query.repositoryId);
    return { sessions };
  });

  app.post('/sessions', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    const body = CreateSessionRequestSchema.parse(request.body);

    const repo = await deps.store.findRepositoryById(userId, body.repositoryId);
    if (!repo) {
      throw new HttpError(404, 'repository_not_found', 'Repositorio no encontrado.');
    }

    // Guardia doble: bloquea tanto baseBranch como la rama por defecto real del repositorio
    const branchCheck = validateWorkBranchName(body.workBranch, repo.defaultBranch);
    if (!branchCheck.valid) {
      throw new HttpError(400, 'protected_branch', branchCheck.reason);
    }

    if (!repo.workflowConfigured) {
      throw new HttpError(
        409,
        'workflow_not_configured',
        `El repositorio ${repo.owner}/${repo.name} aún no tiene instalado ${'.github/workflows/devpulse.yml'}. Copia la plantilla de DevPulse en ese repo y añade los secretos GEMINI_API_KEY y DEVPULSE_WEBHOOK_HMAC_SECRET en GitHub Actions.`,
      );
    }

    const { user, githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    if (body.createBranch) {
      try {
        await deps.githubClient.createBranch(
          githubAccessToken,
          repo.owner,
          repo.name,
          body.baseBranch,
          branchCheck.normalized,
          repo.defaultBranch,
        );
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('BRANCH_ALREADY_EXISTS:')) {
          throw new HttpError(
            409,
            'branch_already_exists',
            `La rama "${branchCheck.normalized}" ya existe en ${repo.owner}/${repo.name}. Elige otro nombre o desactiva "Crear nueva rama" para reutilizar la existente.`,
          );
        }
        throw error;
      }
    }

    const hasInitialPrompt = Boolean(body.initialPrompt && body.initialPrompt.trim().length > 0);
    const session = await deps.store.createSession(userId, {
      repositoryId: repo.id,
      title: body.title ?? buildDefaultSessionTitle(branchCheck.normalized, body.initialPrompt),
      baseBranch: body.baseBranch,
      workBranch: branchCheck.normalized,
      status: hasInitialPrompt ? 'running' : 'active',
      llmModel: body.llmModel ?? deps.env.defaultLlmModel,
      reasoningEffort: body.reasoningEffort ?? null,
    });

    if (!hasInitialPrompt || !body.initialPrompt) {
      return reply.status(201).send({ session });
    }

    const initialMessage = await deps.store.addMessage(session.id, {
      role: 'user',
      content: body.initialPrompt,
      inputMode: body.inputMode,
    });

    const initialRun = await deps.store.createRun(session.id, {
      messageId: initialMessage.id,
      status: 'queued',
    });

    const contextPackage = buildRunnerContextPackage({
      session,
      repository: repo,
      runId: initialRun.id,
      messages: [initialMessage],
      llmProvider: user.llmProvider,
      llmModel: session.llmModel ?? body.llmModel ?? deps.env.defaultLlmModel,
      reasoningEffort: session.reasoningEffort ?? body.reasoningEffort ?? undefined,
      maxAgentSteps: deps.env.maxAgentSteps,
    });

    try {
      await deps.githubClient.dispatchAgentWorkflow(githubAccessToken, {
        owner: repo.owner,
        repo: repo.name,
        workBranch: session.workBranch,
        sessionId: session.id,
        runId: initialRun.id,
        callbackUrl: `${deps.env.apiPublicUrl.replace(/\/$/, '')}/webhooks/github-actions`,
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('WORKFLOW_NOT_FOUND:')) {
        throw new HttpError(
          409,
          'workflow_not_configured',
          `GitHub no encontró .github/workflows/devpulse.yml en ${repo.owner}/${repo.name} (rama ${session.workBranch}). Instala el workflow primero para ejecutar el agente.`,
        );
      }
      throw error;
    }

    return reply.status(201).send({
      session,
      initialMessage,
      initialRun,
      contextPackage,
    });
  });

  app.get('/sessions/:id', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }

    return detail;
  });

  app.post('/sessions/:id/messages', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);
    const body = CreateMessageRequestSchema.parse(request.body);

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }

    if (!canTransitionSessionStatus(detail.session.status, 'running')) {
      throw new HttpError(
        409,
        'invalid_session_transition',
        `No se pueden enviar nuevas iteraciones cuando la sesión está en estado "${detail.session.status}".`,
      );
    }

    if (!detail.repository.workflowConfigured) {
      throw new HttpError(
        409,
        'workflow_not_configured',
        `El repositorio ${detail.repository.owner}/${detail.repository.name} aún no tiene instalado .github/workflows/devpulse.yml. Copia la plantilla de DevPulse en ese repo y añade los secretos GEMINI_API_KEY y DEVPULSE_WEBHOOK_HMAC_SECRET en GitHub Actions.`,
      );
    }

    const { user, githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const message = await deps.store.addMessage(detail.session.id, {
      role: 'user',
      content: body.content,
      inputMode: body.inputMode,
    });

    const run = await deps.store.createRun(detail.session.id, {
      messageId: message.id,
      status: 'queued',
    });

    const updatedSession = await deps.store.updateSession(userId, detail.session.id, {
      status: 'running',
      ...(body.llmModel !== undefined ? { llmModel: body.llmModel } : {}),
      ...(body.reasoningEffort !== undefined ? { reasoningEffort: body.reasoningEffort } : {}),
    });

    const effectiveSession = updatedSession ?? detail.session;
    const lastRun = detail.runs.at(-1);
    const contextPackage = buildRunnerContextPackage({
      session: effectiveSession,
      repository: detail.repository,
      runId: run.id,
      messages: [...detail.messages, message],
      lastRunChecks: lastRun?.checks ?? [],
      llmProvider: user.llmProvider,
      llmModel: effectiveSession.llmModel ?? body.llmModel ?? deps.env.defaultLlmModel,
      reasoningEffort: effectiveSession.reasoningEffort ?? body.reasoningEffort ?? undefined,
      maxAgentSteps: deps.env.maxAgentSteps,
    });

    await deps.githubClient.dispatchAgentWorkflow(githubAccessToken, {
      owner: detail.repository.owner,
      repo: detail.repository.name,
      workBranch: detail.session.workBranch,
      sessionId: detail.session.id,
      runId: run.id,
      callbackUrl: `${deps.env.apiPublicUrl.replace(/\/$/, '')}/webhooks/github-actions`,
    });

    return reply.status(201).send({
      session: updatedSession ?? detail.session,
      message,
      run,
      contextPackage,
    });
  });

  app.get('/sessions/:id/diff', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }

    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const diff = await deps.githubClient.compareBranches(
      githubAccessToken,
      detail.repository.owner,
      detail.repository.name,
      detail.session.baseBranch,
      detail.session.workBranch,
    );

    return diff;
  });

  app.get('/sessions/:id/runs/:runId/logs', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id, runId } = RunLogsParamsSchema.parse(request.params);

    const result = await deps.store.findRunWithChecks(userId, id, runId);
    if (!result) {
      throw new HttpError(404, 'run_not_found', 'Ejecución no encontrada.');
    }

    return result;
  });

  app.get('/sessions/:id/pr/comments', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }
    if (detail.session.prNumber === null) {
      throw new HttpError(409, 'pr_not_open', 'Esta sesión todavía no tiene un Pull Request abierto.');
    }

    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const comments = await deps.githubClient.listPullRequestComments(
      githubAccessToken,
      detail.repository.owner,
      detail.repository.name,
      detail.session.prNumber,
    );

    return {
      prNumber: detail.session.prNumber,
      comments,
    };
  });

  app.post('/sessions/:id/pr', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);
    const body = CreatePrRequestSchema.parse(request.body ?? {});

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }
    if (detail.session.prNumber !== null) {
      throw new HttpError(409, 'pr_already_open', `El PR #${detail.session.prNumber} ya está abierto.`);
    }
    if (!canTransitionSessionStatus(detail.session.status, 'pr_open')) {
      throw new HttpError(
        409,
        'invalid_session_transition',
        `No se puede crear un PR desde el estado "${detail.session.status}".`,
      );
    }

    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const prTitle = body.title ?? detail.session.title;
    const prBody =
      body.body ??
      [
        detail.session.rollingSummary ?? 'Cambios generados y revisados mediante DevPulse.',
        '',
        `Rama de trabajo: \`${detail.session.workBranch}\` (se conservará tras el merge).`,
      ].join('\n');

    const createdPr = await deps.githubClient.createPullRequest(githubAccessToken, {
      owner: detail.repository.owner,
      repo: detail.repository.name,
      baseBranch: detail.session.baseBranch,
      workBranch: detail.session.workBranch,
      title: prTitle,
      body: prBody,
    });

    const updatedSession = await deps.store.updateSession(userId, detail.session.id, {
      status: 'pr_open',
      prNumber: createdPr.prNumber,
      prUrl: createdPr.prUrl,
    });

    return reply.status(201).send({
      session: updatedSession ?? detail.session,
      prNumber: createdPr.prNumber,
      prUrl: createdPr.prUrl,
    });
  });

  app.post('/sessions/:id/pr/merge', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);
    const body = MergePrRequestSchema.parse(request.body ?? {});

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }
    if (detail.session.prNumber === null) {
      throw new HttpError(409, 'pr_not_open', 'Debes crear el Pull Request antes de hacer merge.');
    }
    if (!canTransitionSessionStatus(detail.session.status, 'merged')) {
      throw new HttpError(
        409,
        'invalid_session_transition',
        `No se puede hacer merge desde el estado "${detail.session.status}".`,
      );
    }

    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const mergeResult = await deps.githubClient.mergePullRequest(githubAccessToken, {
      owner: detail.repository.owner,
      repo: detail.repository.name,
      prNumber: detail.session.prNumber,
      mergeMethod: body.mergeMethod,
      commitTitle: body.commitTitle,
    });

    const updatedSession = await deps.store.updateSession(userId, detail.session.id, {
      status: 'merged',
    });

    return {
      session: updatedSession ?? detail.session,
      merged: mergeResult.merged,
      sha: mergeResult.sha,
      branchPreserved: PRESERVE_BRANCH_AFTER_MERGE,
    };
  });

  app.post('/sessions/:id/close', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { id } = SessionIdParamsSchema.parse(request.params);

    const detail = await deps.store.getSessionDetail(userId, id);
    if (!detail) {
      throw new HttpError(404, 'session_not_found', 'Sesión no encontrada.');
    }
    if (!canTransitionSessionStatus(detail.session.status, 'closed')) {
      throw new HttpError(
        409,
        'invalid_session_transition',
        `No se puede cerrar una sesión en estado "${detail.session.status}".`,
      );
    }

    if (detail.session.prNumber !== null) {
      const { githubAccessToken } = await requireUserWithGithubToken(
        deps.store,
        userId,
        deps.env.byokEncryptionKey,
      );
      await deps.githubClient.closePullRequest(
        githubAccessToken,
        detail.repository.owner,
        detail.repository.name,
        detail.session.prNumber,
      );
    }

    const updatedSession = await deps.store.updateSession(userId, detail.session.id, {
      status: 'closed',
    });

    return {
      session: updatedSession ?? detail.session,
      branchPreserved: PRESERVE_BRANCH_AFTER_MERGE,
    };
  });
}
