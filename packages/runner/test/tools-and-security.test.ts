import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  OpenAiCompatibleProvider,
  createLlmProvider,
  extractReadableErrorExcerpt,
  parseFinalAgentResponse,
  resolveSafeWorkspacePath,
} from '../src/index.js';

describe('workspace path security guard', () => {
  let tempDir = '';

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devpulse-guard-'));
    fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, '.git'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'src', 'index.ts'), 'export const ok = true;\n');
    fs.writeFileSync(path.join(tempDir, '.env'), 'SECRET=123\n');
    fs.writeFileSync(path.join(tempDir, '.git', 'config'), '[core]\n');
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('allows valid relative files and blocks traversal, .git, and .env files', () => {
    const safe = resolveSafeWorkspacePath(tempDir, 'src/index.ts');
    expect(safe.endsWith(path.join('src', 'index.ts'))).toBe(true);

    expect(() => resolveSafeWorkspacePath(tempDir, '../outside.txt', { allowMissing: true })).toThrow(
      /fuera del workspace/,
    );
    expect(() => resolveSafeWorkspacePath(tempDir, '.git/config')).toThrow(/interno protegido/);
    expect(() => resolveSafeWorkspacePath(tempDir, '.env')).toThrow(/archivo sensible/);
    expect(() => resolveSafeWorkspacePath(tempDir, '.env.production', { allowMissing: true })).toThrow(
      /archivo sensible/,
    );
  });
});

describe('OpenAiCompatibleProvider (BYOK multi-proveedor)', () => {
  it('supports OpenRouter and Groq with function tool calling', async () => {
    const mockFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Inspeccionando archivos.',
                tool_calls: [
                  {
                    id: 'call_or_1',
                    type: 'function',
                    function: {
                      name: 'read_file',
                      arguments: JSON.stringify({ path: 'src/index.ts' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const provider = createLlmProvider({
      provider: 'openrouter',
      apiKey: 'or-test-key',
      fetchFn: mockFetch,
    });

    expect(provider).toBeInstanceOf(OpenAiCompatibleProvider);

    const turn = await provider.generateTurn({
      systemInstruction: 'Eres DevPulse.',
      history: [{ kind: 'user', text: 'Revisa index.ts' }],
    });

    expect(turn.provider).toBe('openrouter');
    expect(turn.text).toBe('Inspeccionando archivos.');
    expect(turn.toolCalls).toEqual([
      { id: 'call_or_1', name: 'read_file', arguments: { path: 'src/index.ts' } },
    ]);
    expect(turn.usage?.totalTokens).toBe(100);
  });
});

describe('error excerpt and final summary parsing', () => {
  it('strips ANSI escapes and focuses on failing test lines', () => {
    const excerpt = extractReadableErrorExcerpt(
      '\u001b[31mFAIL\u001b[0m tests/ReportFilter.test.ts\nAssertionError: Expected 400 but received 200',
      '',
    );
    expect(excerpt).toContain('FAIL tests/ReportFilter.test.ts');
    expect(excerpt).toContain('Expected 400 but received 200');
    expect(excerpt).not.toContain('\u001b[');
  });

  it('extracts structured JSON summary and falls back cleanly on plain prose', () => {
    const structured = parseFinalAgentResponse(
      '```json\n{"summary":"Filtro corregido.","rollingSummary":"Validación ISO activa.","commitMessage":"fix(reports): validar ISO-8601"}\n```',
      'feat/filtro-fechas',
    );
    expect(structured).toEqual({
      summary: 'Filtro corregido.',
      rollingSummary: 'Validación ISO activa.',
      commitMessage: 'fix(reports): validar ISO-8601',
    });

    const plain = parseFinalAgentResponse('Se ajustó el rango de fechas.', 'feat/filtro-fechas');
    expect(plain.summary).toBe('Se ajustó el rango de fechas.');
    expect(plain.commitMessage).toContain('feat/filtro-fechas');
  });
});
