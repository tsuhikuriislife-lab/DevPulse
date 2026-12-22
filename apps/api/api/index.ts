import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseConnection } from '../src/db/index.js';
import { DrizzleDataStore } from '../src/repositories/drizzle-store.js';

let appPromise: Promise<FastifyInstance> | null = null;

async function runMigrationsIfPresent(db: ReturnType<typeof createDatabaseConnection>['db']): Promise<void> {
  const candidates = [
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(process.cwd(), 'apps/api/drizzle'),
  ];
  const migrationsFolder = candidates.find((dir) => fs.existsSync(path.join(dir, 'meta', '_journal.json')));
  if (migrationsFolder) {
    await migrate(db, { migrationsFolder });
  }
  await db.execute(sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS llm_model text`);
  await db.execute(sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS reasoning_effort text`);
  await db.execute(sql`ALTER TABLE runs ADD COLUMN IF NOT EXISTS progress_log text`);
}

async function getFastifyApp(): Promise<FastifyInstance> {
  if (!appPromise) {
    appPromise = (async () => {
      const env = loadEnv();
      const dbConnection = createDatabaseConnection(env.databaseUrl);
      await runMigrationsIfPresent(dbConnection.db);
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
