import { describe, expect, it, vi } from 'vitest';
import { ApiError, DevPulseApiClient, type FetchLike } from '../src/services/api-client';
import { mapApiSessionDetailToUi } from '../src/state/mappers';

describe('DevPulseApiClient', () => {
  it('sends Bearer JWT headers, queries sessions, and parses JSON responses', async () => {
    const mockFetch = vi.fn<FetchLike>(async (url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe('Bearer jwt-token-123');
      expect(String(url)).toBe('https://api.devpulse.test/sessions?filter=error');
      return new Response(JSON.stringify({ sessions: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const client = new DevPulseApiClient({
      baseUrl: 'https://api.devpulse.test/',
      getToken: () => 'jwt-token-123',
      fetchFn: mockFetch,
    });

    const res = await client.listSessions('error');
    expect(res.sessions).toEqual([]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('surfaces structured Spanish ApiError on HTTP failures', async () => {
    const mockFetch = vi.fn<FetchLike>(async () =>
      new Response(
        JSON.stringify({
          error: 'protected_branch',
          message: 'La rama "main" está protegida.',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    );

    const client = new DevPulseApiClient({
      baseUrl: 'https://api.devpulse.test',
      getToken: () => 'jwt-token-123',
      fetchFn: mockFetch,
    });

    await expect(client.getMe()).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      code: 'protected_branch',
      message: 'La rama "main" está protegida.',
    });
    expect(new ApiError(401, 'unauthorized', 'Sin auth').status).toBe(401);
  });
});

describe('API-to-UI session mappers', () => {
  it('maps session detail, runs, checks, and diff into mobile UI view model', () => {
    const mapped = mapApiSessionDetailToUi({
      session: {
        id: '550e8400-e29b-41d4-a716-446655440001',
        userId: '550e8400-e29b-41d4-a716-446655440002',
        repositoryId: '550e8400-e29b-41d4-a716-446655440003',
        title: 'Filtro fechas',
        baseBranch: 'main',
        workBranch: 'feat/filtro-fechas',
        status: 'needs_fix',
        prNumber: null,
        prUrl: null,
        rollingSummary: 'Falta ajustar formato ISO.',
        createdAt: '2026-12-21T20:00:00.000Z',
        updatedAt: '2026-12-21T20:05:00.000Z',
      },
      repository: {
        id: '550e8400-e29b-41d4-a716-446655440003',
        userId: '550e8400-e29b-41d4-a716-446655440002',
        installationId: null,
        githubRepoId: '100',
        owner: 'mateo',
        name: 'simap-api',
        defaultBranch: 'main',
        workflowConfigured: true,
        enabled: true,
        createdAt: '2026-12-21T19:00:00.000Z',
      },
      messages: [
        {
          id: '550e8400-e29b-41d4-a716-446655440010',
          sessionId: '550e8400-e29b-41d4-a716-446655440001',
          role: 'user',
          content: 'Agrega filtro por fechas',
          inputMode: 'voice',
          createdAt: '2026-12-21T20:01:00.000Z',
        },
      ],
      runs: [
        {
          id: '550e8400-e29b-41d4-a716-446655440020',
          sessionId: '550e8400-e29b-41d4-a716-446655440001',
          messageId: '550e8400-e29b-41d4-a716-446655440010',
          ghRunId: 'gh-1',
          status: 'succeeded',
          commitSha: 'a3f91c2999999',
          filesChangedCount: 3,
          additions: 64,
          deletions: 12,
          summary: 'Se creó el validador, 1 test fallido.',
          startedAt: '2026-12-21T20:01:05.000Z',
          finishedAt: '2026-12-21T20:03:00.000Z',
          checks: [
            {
              id: '550e8400-e29b-41d4-a716-446655440030',
              runId: '550e8400-e29b-41d4-a716-446655440020',
              name: 'test',
              status: 'failed',
              errorExcerpt: 'ReportFilter.test.ts:42 — Expected 400 but received 200',
              logUrl: null,
              createdAt: '2026-12-21T20:03:00.000Z',
            },
          ],
        },
      ],
    });

    expect(mapped.repositoryFullName).toBe('mateo/simap-api');
    expect(mapped.testsFailed).toBe(true);
    expect(mapped.turns).toHaveLength(2);
    expect(mapped.turns[1]?.commitSha).toBe('a3f91c2');
    expect(mapped.checks[0]?.errorExcerpt).toContain('ReportFilter.test.ts:42');
  });
});
