import { DEFAULT_GEMINI_MODEL } from '@devpulse/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  GeminiProvider,
  createLlmProvider,
  parseRunnerArgs,
  validateRunnerContext,
  type GeminiCreateInteractionParams,
  type GeminiInteractionResponse,
  type GeminiInteractionsClient,
} from '../src/index.js';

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
});
