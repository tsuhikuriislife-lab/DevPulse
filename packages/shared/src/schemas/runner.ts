import { z } from 'zod';
import { validateWorkBranchName } from '../branch-policy.js';
import {
  CheckNameSchema,
  CheckStatusSchema,
  LlmProviderSchema,
  MessageRoleSchema,
  ReasoningEffortSchema,
  RunStatusSchema,
} from '../enums.js';
import { RunActivityEventSchema } from './domain.js';

export const RunnerCheckPayloadSchema = z.object({
  name: CheckNameSchema,
  status: CheckStatusSchema,
  errorExcerpt: z.string().max(12000).nullable().default(null),
  logUrl: z.url().nullable().default(null),
});
export type RunnerCheckPayload = z.infer<typeof RunnerCheckPayloadSchema>;

export const RunnerContextMessageSchema = z.object({
  role: MessageRoleSchema,
  content: z.string().min(1),
  createdAt: z.iso.datetime(),
});
export type RunnerContextMessage = z.infer<typeof RunnerContextMessageSchema>;

export const RunnerContextPackageSchema = z
  .object({
    sessionId: z.uuid(),
    runId: z.uuid(),
    repositoryFullName: z.string().regex(/^[^/\s]+\/[^/\s]+$/, 'Formato esperado: owner/repo'),
    baseBranch: z.string().trim().min(1),
    workBranch: z.string().trim().min(1),
    objective: z.string().trim().min(1),
    rollingSummary: z.string().nullable().default(null),
    recentMessages: z.array(RunnerContextMessageSchema).max(20),
    touchedFiles: z.array(z.string().min(1)).default([]),
    lastFailedChecks: z.array(RunnerCheckPayloadSchema).default([]),
    llmProvider: LlmProviderSchema.default('gemini'),
    llmModel: z.string().trim().min(1).optional(),
    reasoningEffort: ReasoningEffortSchema.optional(),
    maxAgentSteps: z.number().int().min(1).max(40).default(15),
  })
  .superRefine((data, ctx) => {
    const branchCheck = validateWorkBranchName(data.workBranch, data.baseBranch);
    if (!branchCheck.valid) {
      ctx.addIssue({
        code: 'custom',
        path: ['workBranch'],
        message: branchCheck.reason,
      });
    }
  });
export type RunnerContextPackage = z.infer<typeof RunnerContextPackageSchema>;

export const RunnerCallbackPayloadSchema = z.object({
  sessionId: z.uuid(),
  runId: z.uuid(),
  ghRunId: z.string().min(1).nullable().default(null),
  status: RunStatusSchema.extract(['succeeded', 'failed']),
  commitSha: z.string().regex(/^[0-9a-f]{7,40}$/i).nullable().default(null),
  filesChangedCount: z.number().int().nonnegative().default(0),
  additions: z.number().int().nonnegative().default(0),
  deletions: z.number().int().nonnegative().default(0),
  summary: z.string().min(1).max(16000),
  rollingSummary: z.string().max(16000).nullable().default(null),
  checks: z.array(RunnerCheckPayloadSchema).default([]),
  finishedAt: z.iso.datetime(),
});
export type RunnerCallbackPayload = z.infer<typeof RunnerCallbackPayloadSchema>;

export const RunnerProgressPayloadSchema = z.object({
  sessionId: z.uuid(),
  runId: z.uuid(),
  ghRunId: z.string().min(1).nullable().optional(),
  event: RunActivityEventSchema,
});
export type RunnerProgressPayload = z.infer<typeof RunnerProgressPayloadSchema>;
