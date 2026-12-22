import { describe, expect, it, vi } from 'vitest';
import { buildRunnerContextPackage } from '../src/services/context-builder.js';
import { parseUnifiedPatch } from '../src/services/diff-parser.js';
import {
  HttpExpoPushService,
  buildRunNotificationPayload,
  isValidExpoPushToken,
} from '../src/services/expo-push.js';

describe('parseUnifiedPatch', () => {
  it('parses unified diff hunks with accurate old and new line numbers', () => {
    const patch = [
      '@@ -18,3 +18,5 @@ export async function listReports(req, res) {',
      ' const { from, to } = req.query;',
      '-return res.json(await listAll());',
      '+if (!isValidRange(from, to)) {',
      '+  return res.status(400).json({ err: "invalid_range" });',
      '+}',
      '+return res.json(await listByDate(from, to));',
      '\\ No newline at end of file',
    ].join('\n');

    const hunks = parseUnifiedPatch(patch);
    expect(hunks).toHaveLength(1);
    const lines = hunks[0]!.lines;
    expect(lines[0]).toEqual({
      type: 'context',
      content: 'const { from, to } = req.query;',
      oldLineNumber: 18,
      newLineNumber: 18,
    });
    expect(lines[1]).toEqual({
      type: 'deletion',
      content: 'return res.json(await listAll());',
      oldLineNumber: 19,
      newLineNumber: null,
    });
    expect(lines[2]).toEqual({
      type: 'addition',
      content: 'if (!isValidRange(from, to)) {',
      oldLineNumber: null,
      newLineNumber: 19,
    });
    expect(lines[6]?.type).toBe('meta');
  });

  it('returns empty array for empty patches', () => {
    expect(parseUnifiedPatch(undefined)).toEqual([]);
    expect(parseUnifiedPatch('')).toEqual([]);
  });
});

describe('buildRunnerContextPackage', () => {
  const sessionId = '550e8400-e29b-41d4-a716-446655440001';
  const userId = '550e8400-e29b-41d4-a716-446655440002';
  const repoId = '550e8400-e29b-41d4-a716-446655440003';
  const runId = '550e8400-e29b-41d4-a716-446655440004';

  it('compacts recent turns, preserves objective, rollingSummary, and failed checks', () => {
    const pkg = buildRunnerContextPackage({
      session: {
        id: sessionId,
        userId,
        repositoryId: repoId,
        title: 'Filtro fechas',
        baseBranch: 'main',
        workBranch: 'feat/filtro-fechas',
        status: 'running',
        prNumber: null,
        prUrl: null,
        rollingSummary: 'Se creó dateRange.ts; falta ajustar formato ISO.',
        createdAt: '2026-12-21T20:00:00.000Z',
        updatedAt: '2026-12-21T20:10:00.000Z',
      },
      repository: {
        id: repoId,
        userId,
        installationId: null,
        githubRepoId: '1001',
        owner: 'mateo',
        name: 'simap-api',
        defaultBranch: 'main',
        workflowConfigured: true,
        enabled: true,
        createdAt: '2026-12-21T19:00:00.000Z',
      },
      runId,
      messages: [
        {
          id: '550e8400-e29b-41d4-a716-446655440010',
          sessionId,
          role: 'user',
          content: 'Agrega filtro por fechas en reportes',
          inputMode: 'voice',
          createdAt: '2026-12-21T20:01:00.000Z',
        },
        {
          id: '550e8400-e29b-41d4-a716-446655440011',
          sessionId,
          role: 'agent',
          content: 'Añadí el validador inicial.',
          inputMode: 'text',
          createdAt: '2026-12-21T20:03:00.000Z',
        },
        {
          id: '550e8400-e29b-41d4-a716-446655440012',
          sessionId,
          role: 'user',
          content: 'Usa formato ISO-8601 estricto',
          inputMode: 'text',
          createdAt: '2026-12-21T20:05:00.000Z',
        },
      ],
      touchedFiles: ['src/routes/reports.ts', 'src/routes/reports.ts'],
      lastRunChecks: [
        {
          id: '550e8400-e29b-41d4-a716-446655440020',
          runId,
          name: 'build',
          status: 'passed',
          errorExcerpt: null,
          logUrl: null,
          createdAt: '2026-12-21T20:04:00.000Z',
        },
        {
          id: '550e8400-e29b-41d4-a716-446655440021',
          runId,
          name: 'test',
          status: 'failed',
          errorExcerpt: 'ReportFilter.test.ts:42 — Expected 400 but received 200',
          logUrl: null,
          createdAt: '2026-12-21T20:04:00.000Z',
        },
      ],
      llmProvider: 'gemini',
      recentTurnsLimit: 2,
    });

    expect(pkg.objective).toBe('Agrega filtro por fechas en reportes');
    expect(pkg.recentMessages).toHaveLength(2);
    expect(pkg.touchedFiles).toEqual(['src/routes/reports.ts']);
    expect(pkg.lastFailedChecks).toHaveLength(1);
    expect(pkg.lastFailedChecks[0]?.name).toBe('test');
    expect(pkg.rollingSummary).toContain('dateRange.ts');
  });
});

describe('ExpoPushService', () => {
  it('validates tokens and sends formatted Spanish notifications', async () => {
    expect(isValidExpoPushToken('ExponentPushToken[abc123XYZ]')).toBe(true);
    expect(isValidExpoPushToken('invalid-token')).toBe(false);

    const mockFetch = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ data: { status: 'ok' } }), { status: 200 }),
    );
    const service = new HttpExpoPushService({ accessToken: 'expo-tok', fetchFn: mockFetch });

    const payload = buildRunNotificationPayload({
      pushToken: 'ExponentPushToken[abc123XYZ]',
      sessionId: '550e8400-e29b-41d4-a716-446655440001',
      repoFullName: 'mateo/simap-api',
      workBranch: 'feat/filtro-fechas',
      runStatus: 'succeeded',
      checks: [{ name: 'test', status: 'failed' }],
    });

    expect(payload.title).toContain('Requiere revisión');
    const result = await service.send(payload);
    expect(result).toEqual({ sent: true });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
