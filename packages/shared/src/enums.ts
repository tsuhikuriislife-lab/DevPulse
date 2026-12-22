import { z } from 'zod';

export const USER_ROLES = ['owner', 'member'] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const SESSION_STATUSES = [
  'active',
  'running',
  'ready_for_review',
  'needs_fix',
  'pr_open',
  'merged',
  'closed',
] as const;
export const SessionStatusSchema = z.enum(SESSION_STATUSES);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SESSION_FILTERS = ['all', 'running', 'review', 'error', 'pr_open'] as const;
export const SessionFilterSchema = z.enum(SESSION_FILTERS);
export type SessionFilter = z.infer<typeof SessionFilterSchema>;

export const MESSAGE_ROLES = ['user', 'agent', 'system'] as const;
export const MessageRoleSchema = z.enum(MESSAGE_ROLES);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const INPUT_MODES = ['text', 'voice'] as const;
export const InputModeSchema = z.enum(INPUT_MODES);
export type InputMode = z.infer<typeof InputModeSchema>;

export const RUN_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export const RunStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const CHECK_NAMES = ['build', 'lint', 'test'] as const;
export const CheckNameSchema = z.enum(CHECK_NAMES);
export type CheckName = z.infer<typeof CheckNameSchema>;

export const CHECK_STATUSES = ['passed', 'failed', 'skipped'] as const;
export const CheckStatusSchema = z.enum(CHECK_STATUSES);
export type CheckStatus = z.infer<typeof CheckStatusSchema>;

export const LLM_PROVIDERS = ['gemini', 'openrouter', 'groq', 'anthropic', 'openai'] as const;
export const LlmProviderSchema = z.enum(LLM_PROVIDERS);
export type LlmProviderName = z.infer<typeof LlmProviderSchema>;

export const DEFAULT_LLM_PROVIDER: LlmProviderName = 'gemini';
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export const REASONING_EFFORTS = ['low', 'medium', 'high'] as const;
export const ReasoningEffortSchema = z.enum(REASONING_EFFORTS);
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;

export const DEFAULT_REASONING_EFFORT: ReasoningEffort = 'medium';
