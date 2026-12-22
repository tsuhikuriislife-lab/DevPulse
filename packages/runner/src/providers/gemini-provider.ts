import { GoogleGenAI, type GoogleGenAIInteraction, type Interactions } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from '@devpulse/shared';
import type {
  AgentToolCall,
  LlmConversationItem,
  LlmProvider,
  LlmThoughtItem,
  LlmTurnRequest,
  LlmTurnResponse,
  LlmUsage,
} from './types.js';

export type GeminiCreateInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;

export type GeminiCreateInteractionParamsStreaming =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsStreaming;

export type GeminiInteractionResponse = Pick<
  GoogleGenAIInteraction,
  'output_text' | 'steps' | 'usage'
>;

export interface GeminiInteractionsClient {
  interactions: {
    create(
      params: GeminiCreateInteractionParams | GeminiCreateInteractionParamsStreaming,
    ): Promise<GeminiInteractionResponse | AsyncIterable<Interactions.InteractionSSEEvent>>;
  };
}

export interface GeminiProviderOptions {
  readonly apiKey: string;
  readonly defaultModel?: string;
  readonly stallTimeoutMs?: number;
  readonly client?: GeminiInteractionsClient;
}

const GEMINI_RETRY_DELAYS_MS = [2000, 5000] as const;
const GEMINI_STREAM_STALL_TIMEOUT_MS = 300_000;

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  );
}

function isTransientGeminiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|500|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later/i.test(
    message,
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Inactividad prolongada (${Math.round(timeoutMs / 1000)}s sin eventos) en ${label}.`,
        ),
      );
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

function safeParseArgumentsJson(
  raw: string,
  fallback?: Record<string, unknown>,
): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return fallback ?? {};
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return fallback ?? {};
  } catch {
    return fallback ?? {};
  }
}

interface StreamStepAccumulator {
  type: string;
  id?: string;
  name?: string;
  argumentsObj?: Record<string, unknown>;
  argumentsRaw: string;
  signature?: string;
  summaryParts: Array<{ type: 'text'; text: string }>;
  text: string;
}

function extractTextFromContentArray(content: unknown): string {
  if (!Array.isArray(content)) {
    return '';
  }
  const chunks: string[] = [];
  for (const part of content) {
    if (
      part &&
      typeof part === 'object' &&
      'type' in part &&
      (part as { type?: unknown }).type === 'text' &&
      'text' in part &&
      typeof (part as { text?: unknown }).text === 'string'
    ) {
      chunks.push((part as { text: string }).text);
    }
  }
  return chunks.join('');
}

async function consumeGeminiStream(
  stream: AsyncIterable<Interactions.InteractionSSEEvent>,
  model: string,
  onThoughtDelta: ((accumulatedThought: string) => void) | undefined,
  stallTimeoutMs: number,
): Promise<{
  readonly text: string;
  readonly toolCalls: AgentToolCall[];
  readonly thoughtItems: LlmThoughtItem[];
  readonly usage?: LlmUsage;
}> {
  const stepsByIndex = new Map<number, StreamStepAccumulator>();
  const iterator = stream[Symbol.asyncIterator]();
  let accumulatedThought = '';
  let usage: LlmUsage | undefined;

  while (true) {
    const nextResult = await withTimeout(
      iterator.next(),
      stallTimeoutMs,
      `stream de Gemini (${model})`,
    );
    if (nextResult.done) {
      break;
    }

    const event = nextResult.value;
    switch (event.event_type) {
      case 'step.start': {
        const step = event.step;
        const acc: StreamStepAccumulator = {
          type: step.type,
          argumentsRaw: '',
          summaryParts: [],
          text: '',
        };
        if (step.type === 'function_call') {
          acc.id = step.id;
          acc.name = step.name;
          if (step.arguments && typeof step.arguments === 'object') {
            acc.argumentsObj = step.arguments as Record<string, unknown>;
          }
        } else if (step.type === 'thought') {
          if (step.signature !== undefined) {
            acc.signature = step.signature;
          }
          const initialSummary = extractTextFromContentArray(step.summary);
          if (initialSummary.length > 0) {
            acc.summaryParts.push({ type: 'text', text: initialSummary });
            accumulatedThought += initialSummary;
            onThoughtDelta?.(accumulatedThought);
          }
        } else if (step.type === 'model_output') {
          acc.text = extractTextFromContentArray(step.content);
        }
        stepsByIndex.set(event.index, acc);
        break;
      }

      case 'step.delta': {
        let acc = stepsByIndex.get(event.index);
        if (!acc) {
          acc = { type: 'unknown', argumentsRaw: '', summaryParts: [], text: '' };
          stepsByIndex.set(event.index, acc);
        }
        const delta = event.delta;
        if (delta.type === 'thought_signature') {
          acc.type = 'thought';
          if (delta.signature !== undefined) {
            acc.signature = delta.signature;
          }
        } else if (delta.type === 'thought_summary') {
          acc.type = 'thought';
          const content = delta.content;
          if (
            content &&
            typeof content === 'object' &&
            'type' in content &&
            content.type === 'text' &&
            'text' in content &&
            typeof content.text === 'string'
          ) {
            acc.summaryParts.push({ type: 'text', text: content.text });
            accumulatedThought += content.text;
            onThoughtDelta?.(accumulatedThought);
          }
        } else if (delta.type === 'text') {
          if (acc.type === 'unknown') {
            acc.type = 'model_output';
          }
          acc.text += delta.text;
        } else if (delta.type === 'arguments_delta') {
          acc.type = 'function_call';
          if (typeof delta.arguments === 'string') {
            acc.argumentsRaw += delta.arguments;
          }
        }
        break;
      }

      case 'step.stop': {
        if (event.step_usage) {
          usage = {
            inputTokens: event.step_usage.total_input_tokens,
            outputTokens: event.step_usage.total_output_tokens,
            totalTokens: event.step_usage.total_tokens,
          };
        }
        break;
      }

      case 'interaction.completed': {
        if (event.interaction?.usage) {
          usage = {
            inputTokens: event.interaction.usage.total_input_tokens,
            outputTokens: event.interaction.usage.total_output_tokens,
            totalTokens: event.interaction.usage.total_tokens,
          };
        }
        break;
      }

      case 'error': {
        throw new Error(event.error?.message ?? 'Error recibido en el stream SSE de Gemini.');
      }

      default:
        break;
    }
  }

  const orderedSteps = Array.from(stepsByIndex.entries())
    .sort(([a], [b]) => a - b)
    .map(([, step]) => step);

  const thoughtItems: LlmThoughtItem[] = [];
  const toolCalls: AgentToolCall[] = [];
  const textChunks: string[] = [];

  for (const step of orderedSteps) {
    if (step.type === 'thought') {
      thoughtItems.push({
        kind: 'thought',
        ...(step.signature !== undefined ? { signature: step.signature } : {}),
        ...(step.summaryParts.length > 0 ? { summary: step.summaryParts } : {}),
      });
    } else if (step.type === 'function_call' && step.id && step.name) {
      toolCalls.push({
        id: step.id,
        name: step.name,
        arguments: safeParseArgumentsJson(step.argumentsRaw, step.argumentsObj),
      });
    } else if (step.type === 'model_output' && step.text.length > 0) {
      textChunks.push(step.text);
    }
  }

  return {
    text: textChunks.join(''),
    toolCalls,
    thoughtItems,
    usage,
  };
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

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;
  readonly defaultModel: string;
  private readonly stallTimeoutMs: number;
  private readonly client: GeminiInteractionsClient;

  constructor(options: GeminiProviderOptions) {
    const apiKey = options.apiKey.trim();
    if (apiKey.length === 0) {
      throw new Error('GEMINI_API_KEY es obligatorio para inicializar GeminiProvider.');
    }

    this.defaultModel = options.defaultModel ?? DEFAULT_GEMINI_MODEL;
    this.stallTimeoutMs = options.stallTimeoutMs ?? GEMINI_STREAM_STALL_TIMEOUT_MS;
    this.client = options.client ?? new GoogleGenAI({ apiKey });
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse> {
    const model = request.model ?? this.defaultModel;

    const params: GeminiCreateInteractionParamsStreaming = {
      model,
      input: toInteractionSteps(request.history),
      store: false,
      stream: true,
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

    for (let attempt = 0; attempt <= GEMINI_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        const result = await this.client.interactions.create(params);
        if (isAsyncIterable<Interactions.InteractionSSEEvent>(result)) {
          const streamed = await consumeGeminiStream(
            result,
            model,
            request.onThoughtDelta,
            this.stallTimeoutMs,
          );
          return {
            provider: this.name,
            model,
            text: streamed.text,
            toolCalls: streamed.toolCalls,
            ...(streamed.thoughtItems.length > 0 ? { thoughtItems: streamed.thoughtItems } : {}),
            usage: streamed.usage,
          };
        }

        const thoughtItems = extractThoughtItems(result.steps);
        return {
          provider: this.name,
          model,
          text: extractTextFromSteps(result),
          toolCalls: extractToolCalls(result.steps),
          ...(thoughtItems.length > 0 ? { thoughtItems } : {}),
          usage: result.usage
            ? {
                inputTokens: result.usage.total_input_tokens,
                outputTokens: result.usage.total_output_tokens,
                totalTokens: result.usage.total_tokens,
              }
            : undefined,
        };
      } catch (error) {
        const delayMs = GEMINI_RETRY_DELAYS_MS[attempt];
        const message = error instanceof Error ? error.message : String(error);
        if (delayMs === undefined || !isTransientGeminiError(error)) {
          throw error;
        }
        console.warn(
          `[devpulse-runner] Reintento ${attempt + 1}/${GEMINI_RETRY_DELAYS_MS.length} para ${model} en ${delayMs}ms: ${message.slice(0, 200)}`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw new Error('No se obtuvo respuesta de Gemini tras los reintentos.');
  }
}
