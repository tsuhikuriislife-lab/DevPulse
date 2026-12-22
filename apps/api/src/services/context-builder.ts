import {
  DEFAULT_GEMINI_MODEL,
  RunnerContextPackageSchema,
  type CheckResult,
  type LlmProviderName,
  type Message,
  type ReasoningEffort,
  type Repository,
  type RunnerContextPackage,
  type Session,
} from '@devpulse/shared';

const DEFAULT_RECENT_TURNS_LIMIT = 10;

export interface BuildContextPackageInput {
  readonly session: Session;
  readonly repository: Repository;
  readonly runId: string;
  readonly messages: readonly Message[];
  readonly touchedFiles?: readonly string[];
  readonly lastRunChecks?: readonly CheckResult[];
  readonly llmProvider: LlmProviderName;
  readonly llmModel?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly maxAgentSteps?: number;
  readonly recentTurnsLimit?: number;
}

/**
 * Ensambla el paquete de contexto compacto que se entrega al runner en cada iteración:
 * 1. Objetivo inicial (primer mensaje de usuario o título de la sesión).
 * 2. Memoria corta: últimos N turnos cronológicos.
 * 3. Memoria comprimida: `rollingSummary` de ejecuciones anteriores.
 * 4. Estado técnico actual: rama base/trabajo, archivos tocados y últimos checks fallidos.
 */
export function buildRunnerContextPackage(input: BuildContextPackageInput): RunnerContextPackage {
  const sortedMessages = [...input.messages].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );

  const firstUserMessage = sortedMessages.find((msg) => msg.role === 'user');
  const objective = firstUserMessage?.content.trim() || input.session.title;

  const limit = Math.min(Math.max(input.recentTurnsLimit ?? DEFAULT_RECENT_TURNS_LIMIT, 1), 20);
  const recentMessages = sortedMessages.slice(-limit).map((msg) => ({
    role: msg.role,
    content: msg.content,
    createdAt: msg.createdAt,
  }));

  const failedChecks = (input.lastRunChecks ?? [])
    .filter((check) => check.status === 'failed')
    .map((check) => ({
      name: check.name,
      status: check.status,
      errorExcerpt: check.errorExcerpt,
      logUrl: check.logUrl,
    }));

  const uniqueFiles = Array.from(new Set(input.touchedFiles ?? []));

  return RunnerContextPackageSchema.parse({
    sessionId: input.session.id,
    runId: input.runId,
    repositoryFullName: `${input.repository.owner}/${input.repository.name}`,
    baseBranch: input.session.baseBranch,
    workBranch: input.session.workBranch,
    objective,
    rollingSummary: input.session.rollingSummary,
    recentMessages,
    touchedFiles: uniqueFiles,
    lastFailedChecks: failedChecks,
    llmProvider: input.llmProvider,
    llmModel: input.llmModel ?? input.session.llmModel ?? DEFAULT_GEMINI_MODEL,
    ...((input.reasoningEffort ?? input.session.reasoningEffort)
      ? { reasoningEffort: input.reasoningEffort ?? input.session.reasoningEffort ?? undefined }
      : {}),
    maxAgentSteps: input.maxAgentSteps ?? 15,
  });
}
