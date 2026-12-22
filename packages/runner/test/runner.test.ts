import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_GEMINI_MODEL } from '@devpulse/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  GeminiProvider,
  createLlmProvider,
  parseRunnerArgs,
  runAgentSession,
  validateRunnerContext,
  type GeminiCreateInteractionParams,
  type GeminiCreateInteractionParamsStreaming,
  type GeminiInteractionResponse,
  type GeminiInteractionsClient,
  type LlmConversationItem,
  type LlmProvider,
  type LlmTurnRequest,
  type LlmTurnResponse,
} from '../src/index.js';
import type { Interactions } from '@google/genai';

describe('GeminiProvider and LlmProvider factory', () => {
  it('calls the @google/genai Interactions API and extracts text + tool calls', async () => {
    const mockCreate = vi.fn<
      (params: GeminiCreateInteractionParams) => Promise<GeminiInteractionResponse>
    >(async () => ({
      output_text: 'Revisaré el archivo de pruebas primero.',
      steps: [
        {
          type: 'thought',
          signature: 'sig_abc123',
        },
        {
          type: 'function_call',
          id: 'call_1',
          name: 'read_file',
          arguments: { path: 'src/report.ts' },
        },
      ],
      usage: {
        total_input_tokens: 120,
        total_output_tokens: 45,
        total_tokens: 165,
      },
    }));

    const mockClient: GeminiInteractionsClient = {
      interactions: { create: mockCreate },
    };

    const provider = createLlmProvider({
      provider: 'gemini',
      apiKey: 'test-key-1234',
      geminiClient: mockClient,
    });

    expect(provider).toBeInstanceOf(GeminiProvider);
    expect(provider.defaultModel).toBe(DEFAULT_GEMINI_MODEL);

    const response = await provider.generateTurn({
      systemInstruction: 'Responde en español técnico.',
      reasoningEffort: 'high',
      history: [{ kind: 'user', text: 'Corrige el filtro de fechas.' }],
      tools: [
        {
          name: 'read_file',
          description: 'Lee un archivo del repositorio.',
          parameters: {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          },
        },
      ],
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const callArgs = mockCreate.mock.calls[0]?.[0];
    expect(callArgs?.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(callArgs?.store).toBe(false);
    expect(callArgs?.system_instruction).toBe('Responde en español técnico.');
    expect(callArgs?.generation_config?.thinking_level).toBe('high');

    expect(response.text).toBe('Revisaré el archivo de pruebas primero.');
    expect(response.toolCalls).toEqual([
      {
        id: 'call_1',
        name: 'read_file',
        arguments: { path: 'src/report.ts' },
      },
    ]);
    expect(response.usage?.totalTokens).toBe(165);
    expect(response.thoughtItems).toEqual([{ kind: 'thought', signature: 'sig_abc123' }]);

    await provider.generateTurn({
      history: [
        { kind: 'user', text: 'Corrige el filtro de fechas.' },
        ...(response.thoughtItems ?? []),
        { kind: 'tool_call', call: response.toolCalls[0]! },
        { kind: 'tool_result', callId: 'call_1', name: 'read_file', result: '{}' },
      ],
    });

    const secondCallInput = mockCreate.mock.calls[1]?.[0]?.input;
    expect(secondCallInput).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'thought', signature: 'sig_abc123' }),
        expect.objectContaining({ type: 'function_call', id: 'call_1', name: 'read_file' }),
      ]),
    );
  });

  it('rejects empty API keys and unsupported providers cleanly', () => {
    expect(() => createLlmProvider({ provider: 'gemini', apiKey: '   ' })).toThrow(/Falta la clave/);
    expect(() => createLlmProvider({ provider: 'anthropic', apiKey: 'sk-ant-123456' })).toThrow(
      /BYOK/,
    );
  });

  it('consumes SSE streaming events, streams thought summaries, and parses tool call JSON', async () => {
    const events: Interactions.InteractionSSEEvent[] = [
      {
        event_type: 'step.start',
        index: 0,
        step: { type: 'thought' },
      },
      {
        event_type: 'step.delta',
        index: 0,
        delta: {
          type: 'thought_summary',
          content: { type: 'text', text: 'Revisaré el archivo principal ' },
        },
      },
      {
        event_type: 'step.delta',
        index: 0,
        delta: {
          type: 'thought_summary',
          content: { type: 'text', text: 'antes de editar.' },
        },
      },
      {
        event_type: 'step.delta',
        index: 0,
        delta: {
          type: 'thought_signature',
          signature: 'sig_stream_999',
        },
      },
      {
        event_type: 'step.start',
        index: 1,
        step: { type: 'function_call', id: 'fc_1', name: 'read_file', arguments: {} },
      },
      {
        event_type: 'step.delta',
        index: 1,
        delta: { type: 'arguments_delta', arguments: '{"path":"src/' },
      },
      {
        event_type: 'step.delta',
        index: 1,
        delta: { type: 'arguments_delta', arguments: 'Main.java"}' },
      },
      {
        event_type: 'step.start',
        index: 2,
        step: { type: 'model_output', content: [] },
      },
      {
        event_type: 'step.delta',
        index: 2,
        delta: { type: 'text', text: 'Voy a leer Main.java.' },
      },
      {
        event_type: 'interaction.completed',
        interaction: {
          id: 'int_1',
          status: 'completed',
          usage: {
            total_input_tokens: 200,
            total_output_tokens: 55,
            total_tokens: 255,
          },
        },
      },
    ];

    async function* makeStream(): AsyncIterable<Interactions.InteractionSSEEvent> {
      for (const ev of events) {
        yield ev;
      }
    }

    const mockCreate = vi.fn<
      (
        params: GeminiCreateInteractionParams | GeminiCreateInteractionParamsStreaming,
      ) => Promise<GeminiInteractionResponse | AsyncIterable<Interactions.InteractionSSEEvent>>
    >(async () => makeStream());

    const provider = createLlmProvider({
      provider: 'gemini',
      apiKey: 'test-key-stream',
      geminiClient: { interactions: { create: mockCreate } },
    });

    const thoughtUpdates: string[] = [];
    const response = await provider.generateTurn({
      history: [{ kind: 'user', text: 'Analiza Main.java' }],
      onThoughtDelta: (text) => thoughtUpdates.push(text),
    });

    expect(mockCreate.mock.calls[0]?.[0]?.stream).toBe(true);
    expect(thoughtUpdates).toEqual([
      'Revisaré el archivo principal ',
      'Revisaré el archivo principal antes de editar.',
    ]);
    expect(response.thoughtItems).toEqual([
      {
        kind: 'thought',
        signature: 'sig_stream_999',
        summary: [
          { type: 'text', text: 'Revisaré el archivo principal ' },
          { type: 'text', text: 'antes de editar.' },
        ],
      },
    ]);
    expect(response.toolCalls).toEqual([
      { id: 'fc_1', name: 'read_file', arguments: { path: 'src/Main.java' } },
    ]);
    expect(response.text).toBe('Voy a leer Main.java.');
    expect(response.usage?.totalTokens).toBe(255);
  });
});

describe('runner CLI helpers', () => {
  const validUuid = '550e8400-e29b-41d4-a716-446655440000';

  it('parses CLI flags', () => {
    expect(parseRunnerArgs(['--help'])).toEqual({ mode: 'help', push: true });
    expect(parseRunnerArgs(['--dry-run', '--no-push', '--context', '{}'])).toEqual({
      mode: 'dry-run',
      contextJson: '{}',
      contextFile: undefined,
      fetchContext: false,
      sessionId: undefined,
      runId: undefined,
      apiUrl: undefined,
      callbackUrl: undefined,
      repoDir: undefined,
      push: false,
    });
  });

  it('validates runner context and blocks protected workBranch', () => {
    const validJson = JSON.stringify({
      sessionId: validUuid,
      runId: validUuid,
      repositoryFullName: 'mateo/simap-api',
      baseBranch: 'main',
      workBranch: 'feat/filtro-fechas',
      objective: 'Añadir filtro por fechas',
      recentMessages: [],
    });

    const parsed = validateRunnerContext(validJson);
    expect(parsed.workBranch).toBe('feat/filtro-fechas');

    const protectedJson = JSON.stringify({
      sessionId: validUuid,
      runId: validUuid,
      repositoryFullName: 'mateo/simap-api',
      baseBranch: 'main',
      workBranch: 'main',
      objective: 'Intento inválido',
      recentMessages: [],
    });

    expect(() => validateRunnerContext(protectedJson)).toThrow();
  });

  it('groups parallel tool_call items before tool_result items to preserve thought_signature', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devpulse-parallel-tools-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'alpha');
      fs.writeFileSync(path.join(tmpDir, 'b.txt'), 'beta');
      fs.writeFileSync(path.join(tmpDir, 'c.txt'), 'gamma');
      execFileSync('git', ['init', '--initial-branch=main'], { cwd: tmpDir });
      execFileSync('git', ['add', '-A'], { cwd: tmpDir });
      execFileSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'init'],
        { cwd: tmpDir },
      );
      execFileSync('git', ['checkout', '-b', 'feat/parallel'], { cwd: tmpDir });

      const observedHistories: Array<readonly LlmConversationItem[]> = [];
      let turn = 0;
      const provider: LlmProvider = {
        name: 'gemini',
        defaultModel: DEFAULT_GEMINI_MODEL,
        async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse> {
          observedHistories.push(request.history);
          turn += 1;
          if (turn === 1) {
            return {
              provider: 'gemini',
              model: DEFAULT_GEMINI_MODEL,
              text: '',
              thoughtItems: [{ kind: 'thought', signature: 'sig_parallel_1' }],
              toolCalls: [
                { id: 'c1', name: 'read_file', arguments: { path: 'a.txt' } },
                { id: 'c2', name: 'read_file', arguments: { path: 'b.txt' } },
                { id: 'c3', name: 'read_file', arguments: { path: 'c.txt' } },
              ],
            };
          }
          return {
            provider: 'gemini',
            model: DEFAULT_GEMINI_MODEL,
            text: JSON.stringify({
              summary: 'Leí los tres archivos.',
              rollingSummary: 'Archivos inspeccionados.',
              commitMessage: 'chore: no-op',
            }),
            toolCalls: [],
          };
        },
      };

      await runAgentSession({
        workspaceRoot: tmpDir,
        provider,
        push: false,
        logger: () => undefined,
        context: {
          sessionId: validUuid,
          runId: validUuid,
          repositoryFullName: 'mateo/test-repo',
          baseBranch: 'main',
          workBranch: 'feat/parallel',
          objective: 'Lee a.txt, b.txt y c.txt',
          rollingSummary: null,
          recentMessages: [],
          touchedFiles: [],
          lastFailedChecks: [],
          llmProvider: 'gemini',
          maxAgentSteps: 4,
        },
      });

      const secondTurnKinds = (observedHistories[1] ?? []).map((item) => item.kind);
      expect(secondTurnKinds).toEqual([
        'user',
        'thought',
        'tool_call',
        'tool_call',
        'tool_call',
        'tool_result',
        'tool_result',
        'tool_result',
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
