import { PRESERVE_BRANCH_AFTER_MERGE } from '@devpulse/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadEnv, type AppEnv } from '../src/config/env.js';
import { InMemoryDataStore } from '../src/repositories/in-memory-store.js';
import { decryptSecret } from '../src/security/crypto.js';
import { signHmacSha256 } from '../src/security/hmac.js';
import type { ExpoPushMessage, ExpoPushService } from '../src/services/expo-push.js';
import type { GithubClient } from '../src/services/github-client.js';

function createMockGithubClient() {
  const createBranch = vi.fn<GithubClient['createBranch']>(async (_tok, _o, _r, _b, workBranch) => ({
    ref: `refs/heads/${workBranch}`,
    sha: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  }));
  const dispatchAgentWorkflow = vi.fn<GithubClient['dispatchAgentWorkflow']>(async () => undefined);
  const createPullRequest = vi.fn<GithubClient['createPullRequest']>(async () => ({
    prNumber: 42,
    prUrl: 'https://github.com/mateo/simap-api/pull/42',
  }));
  const mergePullRequest = vi.fn<GithubClient['mergePullRequest']>(async () => ({
    merged: true,
    sha: '9999999bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    branchPreserved: PRESERVE_BRANCH_AFTER_MERGE,
  }));
  const closePullRequest = vi.fn<GithubClient['closePullRequest']>(async () => undefined);

  const client: GithubClient = {
    async exchangeOAuthCode(code) {
      if (code === 'code-mateo') {
        return {
          githubUserId: '101',
          githubLogin: 'mateo',
          avatarUrl: 'https://avatars.githubusercontent.com/u/101',
          accessToken: 'gho_mateo_token_secret',
        };
      }
      if (code === 'code-ana') {
        return {
          githubUserId: '202',
          githubLogin: 'ana',
          avatarUrl: 'https://avatars.githubusercontent.com/u/202',
          accessToken: 'gho_ana_token_secret',
        };
      }
      return {
        githubUserId: '999',
        githubLogin: 'intruder',
        avatarUrl: null,
        accessToken: 'gho_intruder',
      };
    },
    async listRepositories(accessToken) {
      if (accessToken === 'gho_ana_token_secret') {
        return [
          {
            githubRepoId: '5002',
            owner: 'ana',
            name: 'ana-service',
            defaultBranch: 'main',
            workflowConfigured: true,
          },
        ];
      }
      return [
        {
          githubRepoId: '5001',
          owner: 'mateo',
          name: 'simap-api',
          defaultBranch: 'develop',
          workflowConfigured: true,
        },
      ];
    },
    async listBranches() {
      return [
        { name: 'develop', sha: 'aaa1111', protected: true },
        { name: 'feat/filtro-fechas', sha: 'bbb2222', protected: false },
      ];
    },
    createBranch,
    async compareBranches(_tok, _owner, _repo, baseBranch, workBranch) {
      return {
        baseBranch,
        workBranch,
        aheadBy: 1,
        behindBy: 0,
        totalAdditions: 4,
        totalDeletions: 1,
        commits: [
          {
            sha: 'a3f91c2',
            message: 'feat: filtro por rango de fechas',
            author: 'mateo',
            authoredAt: '2026-12-21T22:00:00.000Z',
          },
        ],
        files: [
          {
            filename: 'src/routes/reports.ts',
            status: 'modified',
            additions: 4,
            deletions: 1,
            hunks: [
              {
                header: '@@ -18,2 +18,5 @@',
                lines: [
                  { type: 'deletion', content: 'return listAll();', oldLineNumber: 18, newLineNumber: null },
                  { type: 'addition', content: 'return listByDate(from, to);', oldLineNumber: null, newLineNumber: 18 },
                ],
              },
            ],
          },
        ],
      };
    },
    dispatchAgentWorkflow,
    createPullRequest,
    async listPullRequestComments() {
      return [
        {
          id: 'issue-1',
          authorLogin: 'elena',
          authorAvatarUrl: null,
          body: 'Probado con ISO-8601. Listo para merge.',
          path: null,
          line: null,
          createdAt: '2026-12-21T22:10:00.000Z',
        },
      ];
    },
    mergePullRequest,
    closePullRequest,
  };

  return {
    client,
    spies: {
      createBranch,
      dispatchAgentWorkflow,
      createPullRequest,
      mergePullRequest,
      closePullRequest,
    },
  };
}

describe('Phase 1 Backend Integration (Multi-tenant, Security, Lifecycle)', () => {
  let app: FastifyInstance;
  let env: AppEnv;
  let store: InMemoryDataStore;
  let sentPushMessages: ExpoPushMessage[];
  let ghMock: ReturnType<typeof createMockGithubClient>;

  let mateoToken = '';
  let mateoUserId = '';
  let anaToken = '';
  let mateoRepoId = '';
  let sessionId = '';
  let firstRunId = '';
  let secondRunId = '';

  beforeAll(async () => {
    env = loadEnv({
      NODE_ENV: 'test',
      ALLOWED_GITHUB_LOGINS: 'mateo,ana',
      WEBHOOK_HMAC_SECRET: 'test-runner-hmac-secret',
      GITHUB_WEBHOOK_SECRET: 'test-github-webhook-secret',
    });
    store = new InMemoryDataStore();
    sentPushMessages = [];
    const expoPush: ExpoPushService = {
      async send(message) {
        sentPushMessages.push(message);
        return { sent: true };
      },
    };
    ghMock = createMockGithubClient();
    app = await buildApp({ env, store, githubClient: ghMock.client, expoPush, logger: false });
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces ALLOWED_GITHUB_LOGINS on OAuth login and issues JWTs for authorized users', async () => {
    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/github',
      payload: { code: 'code-intruder' },
    });
    expect(blocked.statusCode).toBe(403);

    const mateoAuth = await app.inject({
      method: 'POST',
      url: '/auth/github',
      payload: { code: 'code-mateo' },
    });
    expect(mateoAuth.statusCode).toBe(200);
    const mateoBody = mateoAuth.json() as { token: string; user: { id: string; role: string } };
    mateoToken = mateoBody.token;
    mateoUserId = mateoBody.user.id;
    expect(mateoBody.user.role).toBe('owner');

    const anaAuth = await app.inject({
      method: 'POST',
      url: '/auth/github',
      payload: { code: 'code-ana' },
    });
    expect(anaAuth.statusCode).toBe(200);
    anaToken = (anaAuth.json() as { token: string }).token;

    const unauth = await app.inject({ method: 'GET', url: '/me' });
    expect(unauth.statusCode).toBe(401);
  });

  it('encrypts BYOK keys with AES-256-GCM at rest and never returns plaintext', async () => {
    const rawKey = 'AIzaSyDevPulseSecretKey9kL2';
    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/me/settings',
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {
        llmProvider: 'gemini',
        llmApiKey: rawKey,
        expoPushToken: 'ExponentPushToken[mateoPhone123]',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patchJson = patchRes.json() as {
      user: { llmKeyConfigured: boolean; llmKeyLastFour: string; expoPushEnabled: boolean };
    };
    expect(patchJson.user.llmKeyConfigured).toBe(true);
    expect(patchJson.user.llmKeyLastFour).toBe('9kL2');
    expect(patchJson.user.expoPushEnabled).toBe(true);
    expect(patchRes.body).not.toContain(rawKey);

    const dbUser = await store.findUserById(mateoUserId);
    expect(dbUser?.encryptedLlmKey).toBeTruthy();
    expect(dbUser?.encryptedLlmKey).not.toBe(rawKey);
    expect(decryptSecret(dbUser!.encryptedLlmKey!, env.byokEncryptionKey)).toBe(rawKey);
  });

  it('syncs repos per tenant and blocks direct work on main, master, or defaultBranch', async () => {
    const syncMateo = await app.inject({
      method: 'POST',
      url: '/repos/sync',
      headers: { authorization: `Bearer ${mateoToken}` },
    });
    expect(syncMateo.statusCode).toBe(200);
    const reposBody = syncMateo.json() as { repositories: { id: string; name: string }[] };
    expect(reposBody.repositories).toHaveLength(1);
    mateoRepoId = reposBody.repositories[0]!.id;

    // Bloqueo de main
    const mainAttempt = await app.inject({
      method: 'POST',
      url: '/sessions',
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {
        repositoryId: mateoRepoId,
        baseBranch: 'develop',
        workBranch: 'main',
      },
    });
    expect(mainAttempt.statusCode).toBe(400);

    // Bloqueo de defaultBranch real del repo ("develop") aunque baseBranch diga otra cosa
    const defaultAttempt = await app.inject({
      method: 'POST',
      url: '/sessions',
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {
        repositoryId: mateoRepoId,
        baseBranch: 'release/1.0',
        workBranch: 'develop',
      },
    });
    expect(defaultAttempt.statusCode).toBe(400);
    expect(ghMock.spies.createBranch).not.toHaveBeenCalled();
  });

  it('creates a session with dedicated branch, isolates tenants, and verifies HMAC callbacks + Push', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/sessions',
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {
        repositoryId: mateoRepoId,
        baseBranch: 'develop',
        workBranch: 'feat/filtro-fechas',
        createBranch: true,
        initialPrompt: 'Agrega filtro por rango de fechas en reportes',
        inputMode: 'voice',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as {
      session: { id: string; status: string; workBranch: string };
      initialRun: { id: string };
    };
    sessionId = created.session.id;
    firstRunId = created.initialRun.id;
    expect(created.session.status).toBe('running');
    expect(ghMock.spies.createBranch).toHaveBeenCalledTimes(1);
    expect(ghMock.spies.dispatchAgentWorkflow).toHaveBeenCalledTimes(1);

    // Aislamiento multi-tenant estricto: @ana NO puede ver repo, sesión, diff ni logs de @mateo
    const anaBranches = await app.inject({
      method: 'GET',
      url: `/repos/${mateoRepoId}/branches`,
      headers: { authorization: `Bearer ${anaToken}` },
    });
    expect(anaBranches.statusCode).toBe(404);

    const anaSession = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}`,
      headers: { authorization: `Bearer ${anaToken}` },
    });
    expect(anaSession.statusCode).toBe(404);

    const anaDiff = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}/diff`,
      headers: { authorization: `Bearer ${anaToken}` },
    });
    expect(anaDiff.statusCode).toBe(404);

    // Endpoint HMAC para que GitHub Actions descargue el contexto sin secretos en inputs públicos
    const tsNow = String(Math.floor(Date.now() / 1000));
    const ctxSig = signHmacSha256(`${sessionId}:${firstRunId}:${tsNow}`, env.webhookHmacSecret);
    const badCtxRes = await app.inject({
      method: 'GET',
      url: `/webhooks/github-actions/context?sessionId=${sessionId}&runId=${firstRunId}`,
      headers: {
        'x-devpulse-timestamp': tsNow,
        'x-devpulse-signature': 'sha256=invalid',
      },
    });
    expect(badCtxRes.statusCode).toBe(401);

    const okCtxRes = await app.inject({
      method: 'GET',
      url: `/webhooks/github-actions/context?sessionId=${sessionId}&runId=${firstRunId}`,
      headers: {
        'x-devpulse-timestamp': tsNow,
        'x-devpulse-signature': ctxSig,
      },
    });
    expect(okCtxRes.statusCode).toBe(200);
    const ctxJson = okCtxRes.json() as { contextPackage: { workBranch: string; objective: string } };
    expect(ctxJson.contextPackage.workBranch).toBe('feat/filtro-fechas');
    expect(ctxJson.contextPackage.objective).toContain('filtro por rango de fechas');

    // Progreso en tiempo real (HMAC inválido -> 401, válido -> 200 y visible en GET /sessions/:id)
    const progressRaw = JSON.stringify({
      sessionId,
      runId: firstRunId,
      ghRunId: 'gh-9001',
      event: {
        kind: 'thought',
        step: 1,
        maxSteps: 15,
        label: 'Respuesta en 2.1s · 1 herramienta',
        detail: 'Analizando src/validators/dateRange.ts antes de editar.',
        timestamp: '2026-12-21T22:02:00.000Z',
      },
    });
    const badProgressRes = await app.inject({
      method: 'POST',
      url: '/webhooks/github-actions/progress',
      headers: {
        'content-type': 'application/json',
        'x-devpulse-signature': 'sha256=invalid',
      },
      payload: progressRaw,
    });
    expect(badProgressRes.statusCode).toBe(401);

    const okProgressRes = await app.inject({
      method: 'POST',
      url: '/webhooks/github-actions/progress',
      headers: {
        'content-type': 'application/json',
        'x-devpulse-signature': signHmacSha256(progressRaw, env.webhookHmacSecret),
      },
      payload: progressRaw,
    });
    expect(okProgressRes.statusCode).toBe(200);

    const detailWithProgress = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}`,
      headers: { authorization: `Bearer ${mateoToken}` },
    });
    expect(detailWithProgress.statusCode).toBe(200);
    const detailJson = detailWithProgress.json() as {
      runs: Array<{ progressLog?: Array<{ label: string; detail?: string | null }> }>;
    };
    expect(detailJson.runs[0]?.progressLog).toHaveLength(1);
    expect(detailJson.runs[0]?.progressLog?.[0]?.label).toBe('Respuesta en 2.1s · 1 herramienta');

    // Callback HMAC inválido rechazado con 401
    const callbackPayload = {
      sessionId,
      runId: firstRunId,
      ghRunId: 'gh-9001',
      status: 'succeeded' as const,
      commitSha: 'a3f91c2',
      filesChangedCount: 3,
      additions: 64,
      deletions: 12,
      summary: 'Agregué validador de fechas, pero falla 1 test de integración.',
      rollingSummary: 'dateRange.ts creado; ajustar validación ISO en ReportFilter.test.ts.',
      checks: [
        { name: 'build' as const, status: 'passed' as const, errorExcerpt: null, logUrl: null },
        {
          name: 'test' as const,
          status: 'failed' as const,
          errorExcerpt: 'ReportFilter.test.ts:42 — Expected 400 but received 200',
          logUrl: null,
        },
      ],
      finishedAt: '2026-12-21T22:05:00.000Z',
    };
    const rawCallback = JSON.stringify(callbackPayload);

    const badSigRes = await app.inject({
      method: 'POST',
      url: '/webhooks/github-actions',
      headers: {
        'content-type': 'application/json',
        'x-devpulse-signature': 'sha256=deadbeef',
      },
      payload: rawCallback,
    });
    expect(badSigRes.statusCode).toBe(401);

    // Callback HMAC válido actualiza run, checks, estado -> needs_fix y dispara Expo Push
    const validSig = signHmacSha256(rawCallback, env.webhookHmacSecret);
    const okCallback = await app.inject({
      method: 'POST',
      url: '/webhooks/github-actions',
      headers: {
        'content-type': 'application/json',
        'x-devpulse-signature': validSig,
      },
      payload: rawCallback,
    });
    expect(okCallback.statusCode).toBe(200);
    const cbBody = okCallback.json() as { sessionStatus: string; pushSent: boolean };
    expect(cbBody.sessionStatus).toBe('needs_fix');
    expect(cbBody.pushSent).toBe(true);
    expect(sentPushMessages).toHaveLength(1);

    // Diff disponible ANTES de abrir PR + logs de error legibles
    const diffRes = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}/diff`,
      headers: { authorization: `Bearer ${mateoToken}` },
    });
    expect(diffRes.statusCode).toBe(200);
    expect((diffRes.json() as { files: unknown[] }).files).toHaveLength(1);

    const logsRes = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}/runs/${firstRunId}/logs`,
      headers: { authorization: `Bearer ${mateoToken}` },
    });
    expect(logsRes.statusCode).toBe(200);
    expect((logsRes.json() as { checks: { errorExcerpt: string | null }[] }).checks[1]?.errorExcerpt).toContain(
      'ReportFilter.test.ts:42',
    );
  });

  it('completes iteration -> PR creation on demand -> merge preserving branch -> terminal state lock', async () => {
    const iterRes = await app.inject({
      method: 'POST',
      url: `/sessions/${sessionId}/messages`,
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {
        content: 'Corrige el test de fechas inválidas usando formato ISO-8601',
        inputMode: 'text',
      },
    });
    expect(iterRes.statusCode).toBe(201);
    const iterJson = iterRes.json() as {
      run: { id: string };
      contextPackage: { lastFailedChecks: unknown[]; rollingSummary: string };
    };
    secondRunId = iterJson.run.id;
    expect(iterJson.contextPackage.lastFailedChecks).toHaveLength(1);
    expect(iterJson.contextPackage.rollingSummary).toContain('dateRange.ts');

    const greenPayload = JSON.stringify({
      sessionId,
      runId: secondRunId,
      status: 'succeeded',
      commitSha: 'b8e409d',
      filesChangedCount: 2,
      additions: 8,
      deletions: 2,
      summary: 'Todos los tests pasan en verde (24/24).',
      rollingSummary: 'Filtro ISO-8601 completo y verificado.',
      checks: [
        { name: 'build', status: 'passed', errorExcerpt: null, logUrl: null },
        { name: 'lint', status: 'passed', errorExcerpt: null, logUrl: null },
        { name: 'test', status: 'passed', errorExcerpt: null, logUrl: null },
      ],
      finishedAt: '2026-12-21T22:08:00.000Z',
    });

    const greenCb = await app.inject({
      method: 'POST',
      url: '/webhooks/github-actions',
      headers: {
        'content-type': 'application/json',
        'x-devpulse-signature': signHmacSha256(greenPayload, env.webhookHmacSecret),
      },
      payload: greenPayload,
    });
    expect(greenCb.statusCode).toBe(200);
    expect((greenCb.json() as { sessionStatus: string }).sessionStatus).toBe('ready_for_review');

    // Crear PR bajo demanda una sola vez
    const prRes = await app.inject({
      method: 'POST',
      url: `/sessions/${sessionId}/pr`,
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {},
    });
    expect(prRes.statusCode).toBe(201);
    expect((prRes.json() as { prNumber: number }).prNumber).toBe(42);

    const dupPrRes = await app.inject({
      method: 'POST',
      url: `/sessions/${sessionId}/pr`,
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: {},
    });
    expect(dupPrRes.statusCode).toBe(409);

    // Comentarios del PR
    const commentsRes = await app.inject({
      method: 'GET',
      url: `/sessions/${sessionId}/pr/comments`,
      headers: { authorization: `Bearer ${mateoToken}` },
    });
    expect(commentsRes.statusCode).toBe(200);
    expect((commentsRes.json() as { comments: unknown[] }).comments).toHaveLength(1);

    // Merge conservando siempre la rama
    const mergeRes = await app.inject({
      method: 'POST',
      url: `/sessions/${sessionId}/pr/merge`,
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: { mergeMethod: 'squash' },
    });
    expect(mergeRes.statusCode).toBe(200);
    const mergeJson = mergeRes.json() as { session: { status: string }; branchPreserved: boolean };
    expect(mergeJson.session.status).toBe('merged');
    expect(mergeJson.branchPreserved).toBe(true);
    expect(ghMock.spies.mergePullRequest).toHaveBeenCalledTimes(1);

    // Una sesión mergeada no admite más iteraciones
    const postMergeIter = await app.inject({
      method: 'POST',
      url: `/sessions/${sessionId}/messages`,
      headers: { authorization: `Bearer ${mateoToken}` },
      payload: { content: 'Otro cambio después del merge' },
    });
    expect(postMergeIter.statusCode).toBe(409);

    // Webhook oficial de GitHub validado por X-Hub-Signature-256
    const ghEventBody = JSON.stringify({ zen: 'Keep it logically awesome.' });
    const badGh = await app.inject({
      method: 'POST',
      url: '/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-hub-signature-256': 'sha256=invalid',
      },
      payload: ghEventBody,
    });
    expect(badGh.statusCode).toBe(401);

    const okGh = await app.inject({
      method: 'POST',
      url: '/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-hub-signature-256': signHmacSha256(ghEventBody, env.githubWebhookSecret),
      },
      payload: ghEventBody,
    });
    expect(okGh.statusCode).toBe(200);
  });
});
