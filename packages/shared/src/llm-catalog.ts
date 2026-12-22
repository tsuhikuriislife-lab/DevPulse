import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_REASONING_EFFORT,
  type LlmProviderName,
  type ReasoningEffort,
} from './enums.js';

export interface ReasoningEffortOption {
  readonly id: ReasoningEffort;
  readonly label: string;
  readonly description: string;
}

export const REASONING_EFFORT_OPTIONS: readonly ReasoningEffortOption[] = [
  { id: 'low', label: 'Bajo', description: 'Más rápido y económico' },
  { id: 'medium', label: 'Medio', description: 'Equilibrio recomendado' },
  { id: 'high', label: 'Alto', description: 'Razonamiento profundo' },
] as const;

export interface LlmModelOption {
  readonly id: string;
  readonly label: string;
  readonly tag?: string;
  readonly supportsEffort?: boolean;
  readonly defaultEffort?: ReasoningEffort;
}

export interface LlmProviderOption {
  readonly id: LlmProviderName;
  readonly label: string;
  readonly shortLabel: string;
  readonly subtitle: string;
  readonly keyPlaceholder: string;
  readonly defaultModel: string;
  readonly models: readonly LlmModelOption[];
}

export const LLM_PROVIDER_CATALOG: readonly LlmProviderOption[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Google',
    subtitle: 'Google AI Studio · BYOK',
    keyPlaceholder: 'AIzaSy...',
    defaultModel: DEFAULT_GEMINI_MODEL,
    models: [
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        tag: 'Recomendado',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'gemini-3.5-pro',
        label: 'Gemini 3.5 Pro',
        supportsEffort: true,
        defaultEffort: 'high',
      },
      {
        id: 'gemini-3.5-flash',
        label: 'Gemini 3.5 Flash',
        tag: 'Rápido',
        supportsEffort: true,
        defaultEffort: 'low',
      },
      {
        id: 'gemini-2.5-pro',
        label: 'Gemini 2.5 Pro',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        supportsEffort: true,
        defaultEffort: 'low',
      },
    ],
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Anthropic',
    subtitle: 'Anthropic Console · BYOK',
    keyPlaceholder: 'sk-ant-...',
    defaultModel: 'claude-sonnet-4-5',
    models: [
      {
        id: 'claude-sonnet-4-5',
        label: 'Claude Sonnet 4.5',
        tag: 'Recomendado',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'claude-opus-4-1',
        label: 'Claude Opus 4.1',
        supportsEffort: true,
        defaultEffort: 'high',
      },
      {
        id: 'claude-haiku-4-5',
        label: 'Claude Haiku 4.5',
        tag: 'Rápido',
        supportsEffort: true,
        defaultEffort: 'low',
      },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    subtitle: 'OpenAI Platform · BYOK',
    keyPlaceholder: 'sk-...',
    defaultModel: 'gpt-5',
    models: [
      {
        id: 'gpt-5',
        label: 'GPT-5',
        tag: 'Recomendado',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'gpt-5-mini',
        label: 'GPT-5 Mini',
        tag: 'Rápido',
        supportsEffort: true,
        defaultEffort: 'low',
      },
      {
        id: 'gpt-4.1',
        label: 'GPT-4.1',
        supportsEffort: false,
      },
      {
        id: 'o3-mini',
        label: 'o3-mini',
        tag: 'Razonamiento',
        supportsEffort: true,
        defaultEffort: 'high',
      },
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    shortLabel: 'Groq',
    subtitle: 'GroqCloud · Ultra rápido · BYOK',
    keyPlaceholder: 'gsk_...',
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      {
        id: 'llama-3.3-70b-versatile',
        label: 'Llama 3.3 70B Versatile',
        tag: 'Recomendado',
        supportsEffort: false,
      },
      {
        id: 'llama-3.1-8b-instant',
        label: 'Llama 3.1 8B Instant',
        tag: 'Rápido',
        supportsEffort: false,
      },
      {
        id: 'qwen-qwq-32b',
        label: 'Qwen QwQ 32B',
        tag: 'Razonamiento',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    subtitle: 'Multi-modelo unificado · BYOK',
    keyPlaceholder: 'sk-or-v1-...',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    models: [
      {
        id: 'anthropic/claude-sonnet-4.5',
        label: 'Claude Sonnet 4.5',
        tag: 'Recomendado',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'google/gemini-2.5-pro',
        label: 'Gemini 2.5 Pro',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'openai/gpt-5',
        label: 'GPT-5',
        supportsEffort: true,
        defaultEffort: 'medium',
      },
      {
        id: 'deepseek/deepseek-r1',
        label: 'DeepSeek R1',
        tag: 'Razonamiento',
        supportsEffort: true,
        defaultEffort: 'high',
      },
    ],
  },
] as const;

export function getLlmProviderOption(provider: LlmProviderName): LlmProviderOption {
  return (
    LLM_PROVIDER_CATALOG.find((item) => item.id === provider) ?? LLM_PROVIDER_CATALOG[0]!
  );
}

export function getDefaultModelForProvider(provider: LlmProviderName): string {
  return getLlmProviderOption(provider).defaultModel;
}

export function getLlmModelOption(
  provider: LlmProviderName,
  modelId: string,
): LlmModelOption | undefined {
  return getLlmProviderOption(provider).models.find((m) => m.id === modelId);
}

export function getDefaultEffortForModel(
  provider: LlmProviderName,
  modelId: string,
): ReasoningEffort {
  return getLlmModelOption(provider, modelId)?.defaultEffort ?? DEFAULT_REASONING_EFFORT;
}
