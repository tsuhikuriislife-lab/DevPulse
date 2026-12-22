import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDatabaseConnection } from './db/index.js';
import { DrizzleDataStore } from './repositories/drizzle-store.js';

function loadRootEnvFile(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(currentDir, '../../../.env'),
  ];

  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      process.loadEnvFile(envPath);
      return;
    }
  }
}

async function start(): Promise<void> {
  loadRootEnvFile();
  const env = loadEnv();
  const dbConnection = createDatabaseConnection(env.databaseUrl);
  const store = new DrizzleDataStore(dbConnection.db);
  const app = await buildApp({ env, store });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Cerrando servidor DevPulse API');
    await app.close();
    await dbConnection.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({ host: env.host, port: env.port });
  } catch (error) {
    app.log.error(error, 'Error al iniciar el servidor DevPulse API');
    await dbConnection.close();
    process.exit(1);
  }
}

void start();
