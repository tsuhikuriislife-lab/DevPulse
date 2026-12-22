import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { schema } from './schema.js';

export type DatabaseClient = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  readonly pool: Pool;
  readonly db: DatabaseClient;
  close(): Promise<void>;
}

export function createDatabaseConnection(databaseUrl: string): DatabaseConnection {
  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
