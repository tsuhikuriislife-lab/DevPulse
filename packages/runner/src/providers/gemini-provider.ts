import { GoogleGenAI, type GoogleGenAIInteraction, type Interactions } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from '@devpulse/shared';
import type {
  AgentToolCall,
  LlmConversationItem,
  LlmProvider,
  LlmThoughtItem,
  LlmTurnRequest,
  LlmTurnResponse,
} from './types.js';

export type GeminiCreateInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;

export type GeminiInteractionResponse = Pick<
  GoogleGenAIInteraction,
  'output_text' | 'steps' | 'usage'
>;

export interface GeminiInteractionsClient {
  interactions: {
    create(params: GeminiCreateInteractionParams): Promise<GeminiInteractionResponse>;
  };
}

export interface GeminiProviderOptions {
  readonly apiKey: string;
  readonly defaultModel?: string;
  readonly client?: GeminiInteractionsClient;
}

function toInteractionSteps(history: readonly LlmConversationItem[]): Interactions.Step[] {
  return history.map((item): Interactions.Step => {
    switch (item.kind) {
      case 'user':
        return {
          type: 'user_input',
          content: [{ type: 'text', text: item.text }],
        };
      case 'thought':
        return {
          type: 'thought',
          ...(item.signature !== undefined ? { signature: item.signature } : {}),
          ...(item.summary !== undefined
            ? { summary: item.summary as Interactions.ThoughtStep['summary'] }
            : {}),
        };
      case 'assistant':
        return {
          type: 'model_output',
          content: [{ type: 'text', text: item.text }],
        };
      case 'tool_call':
        return {
          type: 'function_call',
          id: item.call.id,
          name: item.call.name,
          arguments: item.call.arguments,
        };
      case 'tool_result':
        return {
          type: 'function_result',
          call_id: item.callId,
          name: item.name,
          result: item.result,
        };
    }
  });
}

function extractThoughtItems(
  steps: readonly Interactions.Step[] | undefined,
): LlmThoughtItem[] {
  if (!steps) {
    return [];
  }

  const thoughts: LlmThoughtItem[] = [];
  for (const step of steps) {
    if (step.type === 'thought') {
      thoughts.push({
        kind: 'thought',
        ...(step.signature !== undefined ? { signature: step.signature } : {}),
        ...(step.summary !== undefined ? { summary: step.summary } : {}),
      });
    }
  }
  return thoughts;
}

function extractToolCalls(steps: readonly Interactions.Step[] | undefined): AgentToolCall[] {
  if (!steps) {
    return [];
  }

  const calls: AgentToolCall[] = [];
  for (const step of steps) {
    if (step.type === 'function_call') {
      calls.push({
        id: step.id,
        name: step.name,
        arguments: step.arguments as Record<string, unknown>,
      });
    }
  }
  return calls;
}

function extractTextFromSteps(interaction: GeminiInteractionResponse): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.length > 0) {
    return interaction.output_text;
  }

  const chunks: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output') {
      continue;
    }
    for (const part of step.content ?? []) {
      if (part.type === 'text' && typeof part.text === 'string') {
        chunks.push(part.text);
      }
    }
  }
  return chunks.join('');
}

function isTransientGeminiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|500|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later/i.test(
    message,
  );
}

const GEMINI_RETRY_DELAYS_MS = [1500, 3500] as const;
const GEMINI_TURN_TIMEOUT_MS = 60_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout (${Math.round(timeoutMs / 1000)}s) esperando respuesta de ${label}.`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;
  readonly defaultModel: string;
  private readonly client: GeminiInteractionsClient;

  constructor(options: GeminiProviderOptions) {
    const apiKey = options.apiKey.trim();
    if (apiKey.length === 0) {
      throw new Error('GEMINI_API_KEY es obligatorio para inicializar GeminiProvider.');
    }

    this.defaultModel = options.defaultModel ?? DEFAULT_GEMINI_MODEL;
    this.client = options.client ?? new GoogleGenAI({ apiKey });
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse> {
    const model = request.model ?? this.defaultModel;

    const params: GeminiCreateInteractionParams = {
      model,
      input: toInteractionSteps(request.history),
      store: false,
      ...(request.systemInstruction ? { system_instruction: request.systemInstruction } : {}),
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              type: 'function' as const,
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            })),
          }
        : {}),
      ...(request.temperature !== undefined ||
      request.maxOutputTokens !== undefined ||
      request.reasoningEffort !== undefined
        ? {
            generation_config: {
              ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
              ...(request.maxOutputTokens !== undefined
                ? { max_output_tokens: request.maxOutputTokens }
                : {}),
              ...(request.reasoningEffort !== undefined
                ? { thinking_level: request.reasoningEffort }
                : {}),
            },
          }
        : {}),
    };

    let response: GeminiInteractionResponse | undefined;
    for (let attempt = 0; attempt <= GEMINI_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        response = await withTimeout(
          this.client.interactions.create(params),
          GEMINI_TURN_TIMEOUT_MS,
          `Gemini (${model})`,
        );
        break;
      } catch (error) {
        const delayMs = GEMINI_RETRY_DELAYS_MS[attempt];
        const message = error instanceof Error ? error.message : String(error);
        const retryable = isTransientGeminiError(error) || /^Timeout \(/i.test(message);
        if (delayMs === undefined || !retryable) {
          throw error;
        }
        console.warn(
          `[devpulse-runner] Reintento ${attempt + 1}/${GEMINI_RETRY_DELAYS_MS.length} para ${model} en ${delayMs}ms: ${message.slice(0, 200)}`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    if (!response) {
      throw new Error('No se obtuvo respuesta de Gemini tras los reintentos.');
    }

    const thoughtItems = extractThoughtItems(response.steps);
    return {
      provider: this.name,
      model,
      text: extractTextFromSteps(response),
      toolCalls: extractToolCalls(response.steps),
      ...(thoughtItems.length > 0 ? { thoughtItems } : {}),
      usage: response.usage
        ? {
            inputTokens: response.usage.total_input_tokens,
            outputTokens: response.usage.total_output_tokens,
            totalTokens: response.usage.total_tokens,
          }
        : undefined,
    };
  }
}
