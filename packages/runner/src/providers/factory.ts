import { DEFAULT_GEMINI_MODEL, type LlmProviderName } from '@devpulse/shared';
import { GeminiProvider, type GeminiInteractionsClient } from './gemini-provider.js';
import { OpenAiCompatibleProvider } from './openai-compat-provider.js';
import type { LlmProvider } from './types.js';

export interface ProviderFactoryConfig {
  readonly provider: LlmProviderName;
  readonly apiKey: string;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly geminiClient?: GeminiInteractionsClient;
  readonly fetchFn?: typeof fetch;
}

const DEFAULT_PROVIDER_MODELS: Record<Exclude<LlmProviderName, 'gemini' | 'anthropic'>, string> = {
  openrouter: 'google/gemma-3-27b-it:free',
  groq: 'llama-3.3-70b-versatile',
  openai: 'gpt-4.1-mini',
};

const DEFAULT_PROVIDER_URLS: Record<Exclude<LlmProviderName, 'gemini' | 'anthropic'>, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  openai: 'https://api.openai.com/v1',
};

export function createLlmProvider(config: ProviderFactoryConfig): LlmProvider {
  const apiKey = config.apiKey.trim();
  if (apiKey.length === 0) {
    throw new Error(`Falta la clave API para el proveedor LLM "${config.provider}".`);
  }

  switch (config.provider) {
    case 'gemini':
      return new GeminiProvider({
        apiKey,
        defaultModel: config.model ?? DEFAULT_GEMINI_MODEL,
        client: config.geminiClient,
      });

    case 'openrouter':
    case 'groq':
    case 'openai':
      return new OpenAiCompatibleProvider({
        provider: config.provider,
        apiKey,
        baseUrl: config.baseUrl ?? DEFAULT_PROVIDER_URLS[config.provider],
        defaultModel: config.model ?? DEFAULT_PROVIDER_MODELS[config.provider],
        extraHeaders:
          config.provider === 'openrouter'
            ? { 'HTTP-Referer': 'https://devpulse.local', 'X-Title': 'DevPulse Runner' }
            : undefined,
        fetchFn: config.fetchFn,
      });

    case 'anthropic':
      throw new Error(
        'El adaptador nativo BYOK para "anthropic" aún no está habilitado. Usa "gemini", "openrouter", "groq" u "openai".',
      );
  }
}
