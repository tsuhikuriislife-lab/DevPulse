import { z } from 'zod';
import { validateWorkBranchName } from '../branch-policy.js';
import {
  InputModeSchema,
  LlmProviderSchema,
  ReasoningEffortSchema,
  SessionFilterSchema,
} from '../enums.js';

export const GithubAuthRequestSchema = z.object({
  code: z.string().min(1, 'El código OAuth de GitHub es obligatorio.'),
  redirectUri: z.url().optional(),
});
export type GithubAuthRequest = z.infer<typeof GithubAuthRequestSchema>;

export const UpdateSettingsRequestSchema = z.object({
  expoPushToken: z.string().min(1).nullable().optional(),
  llmProvider: LlmProviderSchema.optional(),
  /** Se cifra con AES-256-GCM en backend; pasar null para eliminar la clave BYOK. */
  llmApiKey: z.string().min(8).nullable().optional(),
});
export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>;

export const ListSessionsQuerySchema = z.object({
  filter: SessionFilterSchema.default('all'),
  repositoryId: z.uuid().optional(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuerySchema>;

export const CreateSessionRequestSchema = z
  .object({
    repositoryId: z.uuid(),
    title: z.string().trim().min(3).max(160).optional(),
    baseBranch: z.string().trim().min(1).max(200),
    workBranch: z.string().trim().min(1).max(200),
    createBranch: z.boolean().default(true),
    initialPrompt: z.string().trim().min(1).max(8000).optional(),
    inputMode: InputModeSchema.default('text'),
    llmModel: z.string().trim().min(1).max(160).optional(),
    reasoningEffort: ReasoningEffortSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const check = validateWorkBranchName(data.workBranch, data.baseBranch);
    if (!check.valid) {
      ctx.addIssue({
        code: 'custom',
        path: ['workBranch'],
        message: check.reason,
      });
    }
  });
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

export const CreateMessageRequestSchema = z.object({
  content: z.string().trim().min(1, 'La instrucción no puede estar vacía.').max(8000),
  inputMode: InputModeSchema.default('text'),
  llmModel: z.string().trim().min(1).max(160).optional(),
  reasoningEffort: ReasoningEffortSchema.optional(),
});
export type CreateMessageRequest = z.infer<typeof CreateMessageRequestSchema>;

export const CreatePrRequestSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  body: z.string().max(16000).optional(),
});
export type CreatePrRequest = z.infer<typeof CreatePrRequestSchema>;

export const MergeMethodSchema = z.enum(['merge', 'squash', 'rebase']);
export type MergeMethod = z.infer<typeof MergeMethodSchema>;

/**
 * Intencionalmente no expone ninguna opción para borrar la rama:
 * en DevPulse las ramas siempre se conservan tras el merge.
 */
export const MergePrRequestSchema = z.object({
  mergeMethod: MergeMethodSchema.default('squash'),
  commitTitle: z.string().trim().min(1).max(200).optional(),
});
export type MergePrRequest = z.infer<typeof MergePrRequestSchema>;
