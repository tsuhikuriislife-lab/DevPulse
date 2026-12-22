import { z } from 'zod';
import {
  CheckNameSchema,
  CheckStatusSchema,
  InputModeSchema,
  LlmProviderSchema,
  MessageRoleSchema,
  ReasoningEffortSchema,
  RunStatusSchema,
  SessionStatusSchema,
  UserRoleSchema,
} from '../enums.js';

export const IsoDateTimeSchema = z.iso.datetime();

export const UserProfileSchema = z.object({
  id: z.uuid(),
  githubUserId: z.string().min(1),
  githubLogin: z.string().min(1),
  avatarUrl: z.url().nullable(),
  role: UserRoleSchema,
  llmProvider: LlmProviderSchema,
  llmKeyConfigured: z.boolean(),
  llmKeyLastFour: z.string().length(4).nullable(),
  expoPushEnabled: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const RepositorySchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  installationId: z.uuid().nullable(),
  githubRepoId: z.string().min(1),
  owner: z.string().min(1),
  name: z.string().min(1),
  defaultBranch: z.string().min(1),
  workflowConfigured: z.boolean(),
  enabled: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type Repository = z.infer<typeof RepositorySchema>;

export const CheckResultSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  name: CheckNameSchema,
  status: CheckStatusSchema,
  errorExcerpt: z.string().nullable(),
  logUrl: z.url().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type CheckResult = z.infer<typeof CheckResultSchema>;

export const RUN_EVENT_KINDS = [
  'step',
  'thought',
  'tool',
  'verification',
  'git',
  'error',
] as const;
export const RunEventKindSchema = z.enum(RUN_EVENT_KINDS);
export type RunEventKind = z.infer<typeof RunEventKindSchema>;

export const RunActivityEventSchema = z.object({
  kind: RunEventKindSchema,
  step: z.number().int().positive().optional(),
  maxSteps: z.number().int().positive().optional(),
  label: z.string().min(1).max(240),
  detail: z.string().max(1200).nullable().optional(),
  timestamp: IsoDateTimeSchema,
});
export type RunActivityEvent = z.infer<typeof RunActivityEventSchema>;

export const RunSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  messageId: z.uuid().nullable(),
  ghRunId: z.string().nullable(),
  status: RunStatusSchema,
  commitSha: z.string().nullable(),
  filesChangedCount: z.number().int().nonnegative(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  summary: z.string().nullable(),
  startedAt: IsoDateTimeSchema.nullable(),
  finishedAt: IsoDateTimeSchema.nullable(),
  checks: z.array(CheckResultSchema).optional(),
  progressLog: z.array(RunActivityEventSchema).optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const MessageSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  role: MessageRoleSchema,
  content: z.string().min(1),
  inputMode: InputModeSchema,
  createdAt: IsoDateTimeSchema,
});
export type Message = z.infer<typeof MessageSchema>;

export const SessionSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  repositoryId: z.uuid(),
  title: z.string().min(1),
  baseBranch: z.string().min(1),
  workBranch: z.string().min(1),
  status: SessionStatusSchema,
  prNumber: z.number().int().positive().nullable(),
  prUrl: z.url().nullable(),
  rollingSummary: z.string().nullable(),
  llmModel: z.string().trim().min(1).nullable().optional(),
  reasoningEffort: ReasoningEffortSchema.nullable().optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Session = z.infer<typeof SessionSchema>;

export const DiffLineTypeSchema = z.enum(['context', 'addition', 'deletion', 'meta']);
export type DiffLineType = z.infer<typeof DiffLineTypeSchema>;

export const DiffLineSchema = z.object({
  type: DiffLineTypeSchema,
  content: z.string(),
  oldLineNumber: z.number().int().positive().nullable(),
  newLineNumber: z.number().int().positive().nullable(),
});
export type DiffLine = z.infer<typeof DiffLineSchema>;

export const DiffHunkSchema = z.object({
  header: z.string(),
  lines: z.array(DiffLineSchema),
});
export type DiffHunk = z.infer<typeof DiffHunkSchema>;

export const DiffFileStatusSchema = z.enum(['added', 'modified', 'removed', 'renamed']);
export type DiffFileStatus = z.infer<typeof DiffFileStatusSchema>;

export const DiffFileSchema = z.object({
  filename: z.string().min(1),
  previousFilename: z.string().nullable().optional(),
  status: DiffFileStatusSchema,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  hunks: z.array(DiffHunkSchema),
});
export type DiffFile = z.infer<typeof DiffFileSchema>;

export const DiffCommitSchema = z.object({
  sha: z.string().min(7),
  message: z.string(),
  author: z.string(),
  authoredAt: IsoDateTimeSchema,
});
export type DiffCommit = z.infer<typeof DiffCommitSchema>;

export const SessionDiffResponseSchema = z.object({
  baseBranch: z.string().min(1),
  workBranch: z.string().min(1),
  aheadBy: z.number().int().nonnegative(),
  behindBy: z.number().int().nonnegative(),
  totalAdditions: z.number().int().nonnegative(),
  totalDeletions: z.number().int().nonnegative(),
  commits: z.array(DiffCommitSchema),
  files: z.array(DiffFileSchema),
});
export type SessionDiffResponse = z.infer<typeof SessionDiffResponseSchema>;

export const PrCommentSchema = z.object({
  id: z.string().min(1),
  authorLogin: z.string().min(1),
  authorAvatarUrl: z.url().nullable(),
  body: z.string(),
  path: z.string().nullable(),
  line: z.number().int().positive().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type PrComment = z.infer<typeof PrCommentSchema>;
