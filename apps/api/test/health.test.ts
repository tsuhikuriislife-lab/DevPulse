import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv, parseCsvLogins } from '../src/config/env.js';

describe('apps/api base', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      env: loadEnv({ NODE_ENV: 'test', ALLOWED_GITHUB_LOGINS: 'Mateo, dev-team ' }),
      logger: false,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('responds with healthy status and branch preservation policy on GET /health', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      status: string;
      service: string;
      defaultLlmProvider: string;
      preserveBranchesPolicy: boolean;
      timestamp: string;
    };

    expect(body.status).toBe('ok');
    expect(body.service).toBe('devpulse-api');
    expect(body.defaultLlmProvider).toBe('gemini');
    expect(body.preserveBranchesPolicy).toBe(true);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it('normalizes ALLOWED_GITHUB_LOGINS CSV entries', () => {
    expect(parseCsvLogins('Mateo, Ana , ,carlos')).toEqual(['mateo', 'ana', 'carlos']);
    expect(parseCsvLogins('')).toEqual([]);
  });

  it('rejects invalid PORT values in loadEnv', () => {
    expect(() => loadEnv({ PORT: '99999' })).toThrow();
  });
});
