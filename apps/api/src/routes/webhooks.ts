import { RunnerCallbackPayloadSchema, RunnerProgressPayloadSchema } from '@devpulse/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { HttpError } from '../errors/http-error.js';
import type { DataStore } from '../repositories/types.js';
import { verifyHmacSha256 } from '../security/hmac.js';
import { buildRunnerContextPackage } from '../services/context-builder.js';
import {
  buildRunNotificationPayload,
  isValidExpoPushToken,
  type ExpoPushService,
} from '../services/expo-push.js';

const ContextQuerySchema = z.object({
  sessionId: z.uuid(),
  runId: z.uuid(),
});

const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

export interface WebhookRoutesDeps {
  readonly env: AppEnv;
  readonly store: DataStore;
  readonly expoPush: ExpoPushService;
}

export async function registerWebhookRoutes(
  app: FastifyInstance,
  deps: WebhookRoutesDeps,
): Promise<void> {
  // Plugin encapsulado con parser que conserva el Buffer exacto para validar HMAC-SHA256.
  await app.register(async function webhookScope(scopedApp) {
    scopedApp.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (request, body, done) => {
        const rawBuffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
        request.rawBody = rawBuffer;
        try {
          const parsed = rawBuffer.length > 0 ? JSON.parse(rawBuffer.toString('utf8')) : {};
          done(null, parsed);
        } catch (error) {
          done(error as Error);
        }
      },
    );

    scopedApp.get('/webhooks/github-actions/context', async (request) => {
      const query = ContextQuerySchema.parse(request.query);
      const signatureHeader = request.headers['x-devpulse-signature'];
      const timestampHeader = request.headers['x-devpulse-timestamp'];
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
      const timestampRaw = Array.isArray(timestampHeader) ? timestampHeader[0] : timestampHeader;

      const timestampSec = Number.parseInt(timestampRaw ?? '', 10);
      const nowSec = Math.floor(Date.now() / 1000);
      if (
        !timestampRaw ||
        Number.isNaN(timestampSec) ||
        Math.abs(nowSec - timestampSec) > MAX_TIMESTAMP_DRIFT_SECONDS
      ) {
        throw new HttpError(401, 'expired_hmac_timestamp', 'Timestamp de firma HMAC expirado o inválido.');
      }

      const canonical = `${query.sessionId}:${query.runId}:${timestampRaw}`;
      if (!verifyHmacSha256(canonical, signature, deps.env.webhookHmacSecret)) {
        throw new HttpError(401, 'invalid_hmac_signature', 'Firma HMAC-SHA256 inválida.');
      }

      const source = await deps.store.getRunnerContextSource(query.sessionId, query.runId);
      if (!source) {
        throw new HttpError(404, 'run_not_found', 'Sesión o ejecución no encontrada.');
      }

      const contextPackage = buildRunnerContextPackage({
        session: source.session,
        repository: source.repository,
        runId: query.runId,
        messages: source.messages,
        lastRunChecks: source.lastRunChecks,
        llmProvider: source.user.llmProvider,
        llmModel: source.session.llmModel ?? deps.env.defaultLlmModel,
        reasoningEffort: source.session.reasoningEffort ?? undefined,
        maxAgentSteps: deps.env.maxAgentSteps,
      });

      return { contextPackage };
    });

    scopedApp.post('/webhooks/github-actions/progress', async (request) => {
      const signatureHeader = request.headers['x-devpulse-signature'];
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
      const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

      if (!verifyHmacSha256(rawBody, signature, deps.env.webhookHmacSecret)) {
        throw new HttpError(401, 'invalid_hmac_signature', 'Firma HMAC-SHA256 inválida.');
      }

      const payload = RunnerProgressPayloadSchema.parse(request.body);
      const ok = await deps.store.appendRunProgress(payload);
      if (!ok) {
        throw new HttpError(404, 'run_not_found', 'Sesión o ejecución no encontrada para el progreso.');
      }

      return { ok: true };
    });

    scopedApp.post('/webhooks/github-actions', async (request) => {
      const signatureHeader = request.headers['x-devpulse-signature'];
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
      const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

      if (!verifyHmacSha256(rawBody, signature, deps.env.webhookHmacSecret)) {
        throw new HttpError(401, 'invalid_hmac_signature', 'Firma HMAC-SHA256 inválida.');
      }

      const payload = RunnerCallbackPayloadSchema.parse(request.body);
      const result = await deps.store.completeRunFromCallback(payload);
      if (!result) {
        throw new HttpError(404, 'run_not_found', 'Sesión o ejecución no encontrada para el callback.');
      }

      let pushSent = false;
      if (isValidExpoPushToken(result.user.expoPushToken)) {
        const pushMessage = buildRunNotificationPayload({
          pushToken: result.user.expoPushToken,
          sessionId: result.session.id,
          repoFullName: `${result.repository.owner}/${result.repository.name}`,
          workBranch: result.session.workBranch,
          runStatus: payload.status,
          checks: result.checks,
        });
        const pushResult = await deps.expoPush.send(pushMessage);
        pushSent = pushResult.sent;
      }

      return {
        ok: true,
        sessionId: result.session.id,
        sessionStatus: result.session.status,
        runId: result.run.id,
        runStatus: result.run.status,
        checksRecorded: result.checks.length,
        pushSent,
      };
    });

    scopedApp.post('/webhooks/github', async (request) => {
      const signatureHeader = request.headers['x-hub-signature-256'];
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
      const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

      if (!verifyHmacSha256(rawBody, signature, deps.env.githubWebhookSecret)) {
        throw new HttpError(401, 'invalid_github_signature', 'Firma X-Hub-Signature-256 inválida.');
      }

      const eventHeader = request.headers['x-github-event'];
      const event = Array.isArray(eventHeader) ? eventHeader[0] : (eventHeader ?? 'unknown');

      return {
        ok: true,
        event,
        handled: event === 'ping' || event === 'installation' || event === 'issue_comment' || event === 'pull_request_review_comment',
      };
    });
  });
}
