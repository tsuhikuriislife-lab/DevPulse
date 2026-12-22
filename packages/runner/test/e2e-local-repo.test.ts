import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  runAgentSession,
  signRunnerHmac,
  type LlmProvider,
  type LlmTurnRequest,
  type LlmTurnResponse,
} from '../src/index.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

describe('E2E local repository runner execution', () => {
  let rootTemp = '';
  let bareRemoteDir = '';
  let workCloneDir = '';
  let initialMainSha = '';

  beforeAll(() => {
    rootTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'devpulse-e2e-'));
    bareRemoteDir = path.join(rootTemp, 'remote.git');
    workCloneDir = path.join(rootTemp, 'work-repo');

    fs.mkdirSync(bareRemoteDir, { recursive: true });
    git(bareRemoteDir, ['init', '--bare', '--initial-branch=main']);

    git(rootTemp, ['clone', bareRemoteDir, workCloneDir]);
    git(workCloneDir, ['checkout', '-b', 'main']);

    fs.mkdirSync(path.join(workCloneDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(workCloneDir, 'test'), { recursive: true });

    fs.writeFileSync(
      path.join(workCloneDir, 'AGENTS.md'),
      '# Reglas del repo de prueba\nUsar ESM puro y mantener las funciones puras.\n',
    );
    fs.writeFileSync(
      path.join(workCloneDir, 'package.json'),
      JSON.stringify(
        {
          name: 'demo-target-repo',
          type: 'module',
          scripts: {
            test: 'node --test',
          },
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(workCloneDir, 'src', 'dateRange.js'),
      [
        'export function isValidRange(from, to) {',
        '  const start = Date.parse(from);',
        '  const end = Date.parse(to);',
        '  if (Number.isNaN(start) || Number.isNaN(end)) return false;',
        '  return end > start;',
        '}',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(workCloneDir, 'test', 'dateRange.test.js'),
      [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "import { isValidRange } from '../src/dateRange.js';",
        '',
        "test('acepta rango cuando from y to son iguales', () => {",
        "  assert.equal(isValidRange('2026-12-21', '2026-12-21'), true);",
        "  assert.equal(isValidRange('2026-12-22', '2026-12-21'), false);",
        '});',
        '',
      ].join('\n'),
    );

    git(workCloneDir, ['add', '-A']);
    git(workCloneDir, [
      '-c',
      'user.name=Test Setup',
      '-c',
      'user.email=test@devpulse.local',
      'commit',
      '-m',
      'chore: initial fixture repo',
    ]);
    git(workCloneDir, ['push', '-u', 'origin', 'main']);
    initialMainSha = git(bareRemoteDir, ['rev-parse', 'refs/heads/main']);

    // Crea la rama dedicada de trabajo como haría el backend antes de disparar workflow_dispatch
    git(workCloneDir, ['checkout', '-b', 'feat/filtro-fechas']);
    git(workCloneDir, ['push', '-u', 'origin', 'feat/filtro-fechas']);
  });

  afterAll(() => {
    fs.rmSync(rootTemp, { recursive: true, force: true });
  });

  it('reads AGENTS.md, fixes buggy code, verifies via npm test, pushes ONLY to workBranch, and sends valid HMAC callback', async () => {
    const observedSystemPrompts: string[] = [];
    let turnIndex = 0;

    const scriptedProvider: LlmProvider = {
      name: 'gemini',
      defaultModel: 'gemini-4-hydrogen',
      async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse> {
        if (request.systemInstruction) {
          observedSystemPrompts.push(request.systemInstruction);
        }
        turnIndex += 1;

        if (turnIndex === 1) {
          return {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            text: '',
            toolCalls: [{ id: 'c1', name: 'list_files', arguments: {} }],
          };
        }
        if (turnIndex === 2) {
          return {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            text: '',
            toolCalls: [{ id: 'c2', name: 'read_file', arguments: { path: 'src/dateRange.js' } }],
          };
        }
        if (turnIndex === 3) {
          return {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            text: '',
            toolCalls: [
              {
                id: 'c3',
                name: 'replace_in_file',
                arguments: {
                  path: 'src/dateRange.js',
                  target: 'return end > start;',
                  replacement: 'return end >= start;',
                },
              },
            ],
          };
        }
        if (turnIndex === 4) {
          return {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            text: '',
            toolCalls: [{ id: 'c4', name: 'run_verification', arguments: { checks: ['test'] } }],
          };
        }

        return {
          provider: 'gemini',
          model: 'gemini-4-hydrogen',
          text: JSON.stringify({
            summary: 'Corregí isValidRange en src/dateRange.js para aceptar fechas iguales (>=).',
            rollingSummary: 'dateRange.js corregido; suite node --test en verde.',
            commitMessage: 'fix(date-range): permitir fecha inicial igual a fecha final',
          }),
          toolCalls: [],
        };
      },
    };

    const capturedCallbacks: Array<{ url: string; signature: string | null; rawBody: string }> = [];
    const capturedProgress: Array<{ url: string; signature: string | null; rawBody: string }> = [];
    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      const headers = new Headers(init?.headers);
      const entry = {
        url: urlStr,
        signature: headers.get('x-devpulse-signature'),
        rawBody: String(init?.body ?? ''),
      };
      if (urlStr.endsWith('/progress')) {
        capturedProgress.push(entry);
      } else {
        capturedCallbacks.push(entry);
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const hmacSecret = 'e2e-runner-hmac-secret';
    const result = await runAgentSession({
      workspaceRoot: workCloneDir,
      provider: scriptedProvider,
      push: true,
      callbackUrl: 'https://api.devpulse.test/webhooks/github-actions',
      hmacSecret,
      fetchFn: mockFetch,
      logger: () => undefined,
      context: {
        sessionId: '550e8400-e29b-41d4-a716-446655440001',
        runId: '550e8400-e29b-41d4-a716-446655440002',
        repositoryFullName: 'mateo/demo-target-repo',
        baseBranch: 'main',
        workBranch: 'feat/filtro-fechas',
        objective: 'Aceptar rangos donde la fecha final sea igual o mayor a la inicial.',
        rollingSummary: null,
        recentMessages: [
          {
            role: 'user',
            content: 'Corrige el fallo cuando from y to son iguales.',
            createdAt: '2026-12-21T23:00:00.000Z',
          },
        ],
        touchedFiles: [],
        lastFailedChecks: [],
        llmProvider: 'gemini',
        maxAgentSteps: 8,
      },
    });

    expect(result.guidelinesRead).toContain('AGENTS.md');
    expect(observedSystemPrompts[0]).toContain('Usar ESM puro');
    expect(result.stepsExecuted).toBe(5);
    expect(result.committed).toBe(true);
    expect(result.pushed).toBe(true);
    expect(result.callbackSent).toBe(true);

    expect(result.callbackPayload.status).toBe('succeeded');
    expect(result.callbackPayload.commitSha).toMatch(/^[0-9a-f]{40}$/);
    expect(result.callbackPayload.filesChangedCount).toBe(1);
    expect(result.callbackPayload.additions).toBe(1);
    expect(result.callbackPayload.deletions).toBe(1);
    expect(result.callbackPayload.checks).toEqual([
      { name: 'test', status: 'passed', errorExcerpt: null, logUrl: null },
    ]);

    // Verificar estado real en el remoto bare: workBranch avanzó y main permaneció intacta
    const remoteMainSha = git(bareRemoteDir, ['rev-parse', 'refs/heads/main']);
    const remoteWorkSha = git(bareRemoteDir, ['rev-parse', 'refs/heads/feat/filtro-fechas']);
    expect(remoteMainSha).toBe(initialMainSha);
    expect(remoteWorkSha).toBe(result.callbackPayload.commitSha);

    // Verificar firma HMAC-SHA256 exacta del callback final y de los eventos de progreso
    expect(capturedProgress.length).toBeGreaterThanOrEqual(5);
    expect(capturedProgress[0]!.signature).toBe(
      signRunnerHmac(capturedProgress[0]!.rawBody, hmacSecret),
    );
    expect(capturedCallbacks).toHaveLength(1);
    const cb = capturedCallbacks[0]!;
    expect(cb.signature).toBe(signRunnerHmac(cb.rawBody, hmacSecret));
  });
});
