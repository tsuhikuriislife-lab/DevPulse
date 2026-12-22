import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseConnection } from '../src/db/index.js';
import { DrizzleDataStore } from '../src/repositories/drizzle-store.js';

let appPromise: Promise<FastifyInstance> | null = null;

async function getFastifyApp(): Promise<FastifyInstance> {
  if (!appPromise) {
    appPromise = (async () => {
      const env = loadEnv();
      const dbConnection = createDatabaseConnection(env.databaseUrl);
      const store = new DrizzleDataStore(dbConnection.db);
      const app = await buildApp({ env, store, logger: true });
      await app.ready();
      return app;
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const app = await getFastifyApp();
  app.server.emit('request', req, res);
}
