import type { LlmProviderName, ReasoningEffort } from '@devpulse/shared';

export interface AgentToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface AgentToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Record<string, unknown>;
}

export interface LlmThoughtItem {
  readonly kind: 'thought';
  readonly signature?: string;
  readonly summary?: readonly unknown[];
}

export type LlmConversationItem =
  | {
      readonly kind: 'user';
      readonly text: string;
    }
  | LlmThoughtItem
  | {
      readonly kind: 'assistant';
      readonly text: string;
    }
  | {
      readonly kind: 'tool_call';
      readonly call: AgentToolCall;
    }
  | {
      readonly kind: 'tool_result';
      readonly callId: string;
      readonly name: string;
      readonly result: string;
    };

export interface LlmTurnRequest {
  readonly model?: string;
  readonly systemInstruction?: string;
  readonly history: readonly LlmConversationItem[];
  readonly tools?: readonly AgentToolDefinition[];
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly reasoningEffort?: ReasoningEffort;
  readonly onThoughtDelta?: (accumulatedThought: string) => void;
}

export interface LlmUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
}

export interface LlmTurnResponse {
  readonly provider: LlmProviderName;
  readonly model: string;
  readonly text: string;
  readonly toolCalls: readonly AgentToolCall[];
  /** Pasos `thought` con `signature` (requeridos por Gemini al reenviar `function_call` con `store: false`). */
  readonly thoughtItems?: readonly LlmThoughtItem[];
  readonly usage?: LlmUsage;
}

/**
 * Contrato intercambiable de proveedor LLM para el runner de DevPulse (BYOK multi-proveedor).
 * Permite sustituir Gemini por OpenRouter, Groq, Anthropic u OpenAI sin modificar el bucle del agente.
 */
export interface LlmProvider {
  readonly name: LlmProviderName;
  readonly defaultModel: string;
  generateTurn(request: LlmTurnRequest): Promise<LlmTurnResponse>;
}
