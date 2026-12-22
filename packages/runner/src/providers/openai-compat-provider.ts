import type { LlmProviderName } from '@devpulse/shared';
import type {
  AgentToolCall,
  LlmConversationItem,
  LlmProvider,
  LlmTurnRequest,
  LlmTurnResponse,
} from './types.js';

export interface OpenAiCompatibleProviderOptions {
  readonly provider: Extract<LlmProviderName, 'openrouter' | 'groq' | 'openai'>;
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly defaultModel: string;
  readonly extraHeaders?: Readonly<Record<string, string>>;
  readonly fetchFn?: typeof fetch;
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function toOpenAiMessages(
  systemInstruction: string | undefined,
  history: readonly LlmConversationItem[],
): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [];
  if (systemInstruction && systemInstruction.trim().length > 0) {
    messages.push({ role: 'system', content: systemInstruction });
  }

  for (const item of history) {
    switch (item.kind) {
      case 'user':
        messages.push({ role: 'user', content: item.text });
        break;
      case 'thought':
        // Los pasos thought/signature de Gemini no aplican a Chat Completions.
        break;
      case 'assistant':
        messages.push({ role: 'assistant', content: item.text });
        break;
      case 'tool_call': {
        const last = messages.at(-1);
        const encodedCall = {
          id: item.call.id,
          type: 'function' as const,
          function: {
            name: item.call.name,
            arguments: JSON.stringify(item.call.arguments),
          },
        };
        if (last && last.role === 'assistant') {
          last.tool_calls = [...(last.tool_calls ?? []), encodedCall];
        } else {
          messages.push({ role: 'assistant', content: null, tool_calls: [encodedCall] });
        }
        break;
      }
      case 'tool_result':
        messages.push({
          role: 'tool',
          tool_call_id: item.callId,
          name: item.name,
          content: item.result,
        });
        break;
    }
  }

  return messages;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

/**
 * Proveedor intercambiable compatible con la API Chat Completions (OpenRouter `:free`, Groq, OpenAI).
 * Habilita BYOK multi-proveedor sin alterar el bucle del agente.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: Extract<LlmProviderName, 'openrouter' | 'groq' | 'openai'>;
  readonly defaultModel: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly extraHeaders: Readonly<Record<string, string>>;
  private readonly fetchFn: typeof fetch;

  constructor(options: OpenAiCompatibleProviderOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new Error(`Falta la clave API para el proveedor "${options.provider}".`);
    }
    this.name = options.provider;
    this.defaultModel = options.defaultModel;
    this.apiKey = options.apiKey.trim();
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.extraHeaders = options.extraHeaders ?? {};
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse> {
    const model = request.model ?? this.defaultModel;
    const response = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...this.extraHeaders,
      },
      body: JSON.stringify({
        model,
        messages: toOpenAiMessages(request.systemInstruction, request.history),
        ...(request.tools && request.tools.length > 0
          ? {
              tools: request.tools.map((tool) => ({
                type: 'function',
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
            }
          : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxOutputTokens !== undefined ? { max_tokens: request.maxOutputTokens } : {}),
        ...(request.reasoningEffort !== undefined
          ? this.name === 'openrouter'
            ? { reasoning: { effort: request.reasoningEffort } }
            : { reasoning_effort: request.reasoningEffort }
          : {}),
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(
        `Error HTTP ${response.status} del proveedor ${this.name}: ${errorText.slice(0, 300)}`,
      );
    }

    const data = (await response.json()) as OpenAiChatResponse;
    const choiceMessage = data.choices?.[0]?.message;

    const toolCalls: AgentToolCall[] = (choiceMessage?.tool_calls ?? []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      arguments: safeParseJsonObject(tc.function.arguments),
    }));

    return {
      provider: this.name,
      model,
      text: choiceMessage?.content ?? '',
      toolCalls,
      usage: data.usage
        ? {
            inputTokens: data.usage.prompt_tokens,
            outputTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
    };
  }
}
