import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { PRESERVE_BRANCH_AFTER_MERGE } from '@devpulse/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { loadEnv, type AppEnv } from './config/env.js';
import { HttpError } from './errors/http-error.js';
import { InMemoryDataStore } from './repositories/in-memory-store.js';
import type { DataStore } from './repositories/types.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerReposRoutes } from './routes/repos.js';
import { registerSessionsRoutes } from './routes/sessions.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { HttpExpoPushService, type ExpoPushService } from './services/expo-push.js';
import { OctokitGithubClient, type GithubClient } from './services/github-client.js';

export interface BuildAppOptions {
  readonly env?: AppEnv;
  readonly store?: DataStore;
  readonly githubClient?: GithubClient;
  readonly expoPush?: ExpoPushService;
  readonly logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();
  const store = options.store ?? new InMemoryDataStore();
  const githubClient =
    options.githubClient ??
    new OctokitGithubClient({
      oauthClientId: env.githubOauthClientId,
      oauthClientSecret: env.githubOauthClientSecret,
      appId: env.githubAppId,
      appPrivateKey: env.githubAppPrivateKey,
    });
  const expoPush =
    options.expoPush ?? new HttpExpoPushService({ accessToken: env.expoAccessToken });

  const app = Fastify({
    logger: options.logger ?? env.nodeEnv !== 'test',
  });

  app.decorateRequest('authUser', null);

  await app.register(cors, {
    origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((o) => o.trim()),
  });

  await app.register(rateLimit, {
    max: env.rateLimitMax,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.authUser?.userId ?? request.ip,
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'validation_error',
        message: 'Los datos enviados no son válidos.',
        issues: error.issues,
      });
    }

    if (error instanceof HttpError) {
      return reply.status(error.statusCode).send({
        error: error.code,
        message: error.message,
      });
    }

    const maybeFastifyError = error as { statusCode?: number; code?: string; message?: string };
    if (typeof maybeFastifyError.statusCode === 'number' && maybeFastifyError.statusCode < 500) {
      return reply.status(maybeFastifyError.statusCode).send({
        error: maybeFastifyError.code ?? 'bad_request',
        message: maybeFastifyError.message ?? 'Solicitud inválida.',
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      error: 'internal_server_error',
      message: 'Error interno del servidor.',
    });
  });

  app.get('/', async () => ({
    service: 'devpulse-api' as const,
    status: 'ok' as const,
    health: '/health',
    defaultLlmProvider: env.defaultLlmProvider,
    defaultLlmModel: env.defaultLlmModel,
    preserveBranchesPolicy: PRESERVE_BRANCH_AFTER_MERGE,
  }));

  app.get('/health', async () => ({
    status: 'ok' as const,
    service: 'devpulse-api' as const,
    defaultLlmProvider: env.defaultLlmProvider,
    defaultLlmModel: env.defaultLlmModel,
    preserveBranchesPolicy: PRESERVE_BRANCH_AFTER_MERGE,
    timestamp: new Date().toISOString(),
  }));

  await registerAuthRoutes(app, { env, store, githubClient });
  await registerReposRoutes(app, { env, store, githubClient });
  await registerSessionsRoutes(app, { env, store, githubClient });
  await registerWebhookRoutes(app, { env, store, expoPush });

  return app;
}
