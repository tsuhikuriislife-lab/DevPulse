import {
  RunnerCallbackPayloadSchema,
  RunnerContextPackageSchema,
  type RunActivityEvent,
  type RunnerCallbackPayload,
  type RunnerCheckPayload,
  type RunnerContextPackage,
} from '@devpulse/shared';
import { sendSignedCallback, sendSignedProgress } from '../callback/callback-client.js';
import { commitAndPushWorkBranch, ensureSafeWorkBranch } from '../git/git-ops.js';
import {
  buildAgentSystemPrompt,
  buildInitialUserPrompt,
  loadRepositoryGuidelines,
  parseFinalAgentResponse,
} from '../prompt/system-prompt.js';
import type { LlmConversationItem, LlmProvider, LlmThoughtItem } from '../providers/types.js';
import { AGENT_TOOL_DEFINITIONS, executeRepoTool } from '../tools/repo-tools.js';
import { runRepositoryVerification } from '../tools/verifier.js';

const DEFAULT_RUNNER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_TOOL_OUTPUT_CHARS = 12_000;
const KEEP_FULL_TOOL_RESULTS = 4;
const OLD_TOOL_RESULT_MAX_CHARS = 500;
const MAX_PROGRESS_DETAIL_CHARS = 600;

/**
 * Compacta resultados de herramientas antiguos (de forma agnóstica al proveedor)
 * para evitar reenviar decenas de KB en cada turno, manteniendo íntegros los más recientes.
 */
function compactHistoryForNextTurn(
  history: readonly LlmConversationItem[],
): LlmConversationItem[] {
  const toolResultIndices: number[] = [];
  for (let i = 0; i < history.length; i += 1) {
    if (history[i]?.kind === 'tool_result') {
      toolResultIndices.push(i);
    }
  }

  if (toolResultIndices.length <= KEEP_FULL_TOOL_RESULTS) {
    return [...history];
  }

  const keepFullFrom = new Set(toolResultIndices.slice(-KEEP_FULL_TOOL_RESULTS));
  return history.map((item, idx) => {
    if (
      item.kind !== 'tool_result' ||
      keepFullFrom.has(idx) ||
      item.result.length <= OLD_TOOL_RESULT_MAX_CHARS
    ) {
      return item;
    }
    return {
      ...item,
      result: `${item.result.slice(0, OLD_TOOL_RESULT_MAX_CHARS)}\n... [salida anterior compactada para reducir latencia]`,
    };
  });
}

function truncateDetail(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= MAX_PROGRESS_DETAIL_CHARS) {
    return clean;
  }
  return `${clean.slice(0, MAX_PROGRESS_DETAIL_CHARS - 1)}…`;
}

function extractThoughtSummaryText(thoughtItems: readonly LlmThoughtItem[] | undefined): string {
  if (!thoughtItems || thoughtItems.length === 0) {
    return '';
  }
  const chunks: string[] = [];
  for (const item of thoughtItems) {
    if (!item.summary) {
      continue;
    }
    for (const part of item.summary) {
      if (
        part &&
        typeof part === 'object' &&
        'type' in part &&
        (part as { type?: unknown }).type === 'text' &&
        'text' in part &&
        typeof (part as { text?: unknown }).text === 'string'
      ) {
        chunks.push((part as { text: string }).text.trim());
      }
    }
  }
  return truncateDetail(chunks.join('\n'));
}

function formatToolLabel(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'list_files': {
      const dir = typeof args.directory === 'string' && args.directory.trim() ? args.directory.trim() : '.';
      return `Listando archivos (${dir})`;
    }
    case 'search_text': {
      const query = typeof args.query === 'string' ? args.query.trim().slice(0, 48) : '';
      return `Buscando "${query}"`;
    }
    case 'read_file': {
      const target = typeof args.path === 'string' ? args.path.trim() : '';
      return `Leyendo ${target || 'archivo'}`;
    }
    case 'write_file': {
      const target = typeof args.path === 'string' ? args.path.trim() : '';
      return `Escribiendo ${target || 'archivo'}`;
    }
    case 'replace_in_file': {
      const target = typeof args.path === 'string' ? args.path.trim() : '';
      return `Editando ${target || 'archivo'}`;
    }
    case 'run_verification':
      return 'Ejecutando verificación (build/lint/test)';
    default:
      return `Ejecutando herramienta ${toolName}`;
  }
}

export interface RunAgentSessionOptions {
  readonly workspaceRoot: string;
  readonly context: RunnerContextPackage;
  readonly provider: LlmProvider;
  readonly push?: boolean;
  readonly ghRunId?: string | null;
  readonly timeoutMs?: number;
  readonly commandTimeoutMs?: number;
  readonly callbackUrl?: string;
  readonly hmacSecret?: string;
  readonly fetchFn?: typeof fetch;
  readonly logger?: (message: string) => void;
}

export interface RunAgentSessionResult {
  readonly callbackPayload: RunnerCallbackPayload;
  readonly stepsExecuted: number;
  readonly guidelinesRead: readonly string[];
  readonly committed: boolean;
  readonly pushed: boolean;
  readonly callbackSent: boolean;
}

function truncateToolOutput(output: string): string {
  if (output.length <= MAX_TOOL_OUTPUT_CHARS) {
    return output;
  }
  return `${output.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n... [salida truncada]`;
}

export async function runAgentSession(
  options: RunAgentSessionOptions,
): Promise<RunAgentSessionResult> {
  const context = RunnerContextPackageSchema.parse(options.context);
  const log = options.logger ?? ((msg: string) => console.log(`[devpulse-runner] ${msg}`));
  const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_RUNNER_TIMEOUT_MS);

  let stepsExecuted = 0;
  let guidelinesRead: readonly string[] = [];
  let latestChecks: RunnerCheckPayload[] | null = null;
  let editedSinceLastVerification = false;
  let anyFileEdited = false;
  let lastAssistantText = '';

  const resolvedGhRunId = options.ghRunId ?? process.env.GITHUB_RUN_ID ?? null;

  const dispatchCallbackIfConfigured = async (
    payload: RunnerCallbackPayload,
  ): Promise<boolean> => {
    if (!options.callbackUrl || !options.hmacSecret) {
      return false;
    }
    await sendSignedCallback({
      callbackUrl: options.callbackUrl,
      hmacSecret: options.hmacSecret,
      payload,
      fetchFn: options.fetchFn,
    });
    return true;
  };

  const reportProgress = async (
    eventInput: Omit<RunActivityEvent, 'timestamp'>,
  ): Promise<void> => {
    const event: RunActivityEvent = {
      ...eventInput,
      timestamp: new Date().toISOString(),
    };
    const detailSuffix = event.detail ? ` — ${event.detail.replace(/\s+/g, ' ').slice(0, 160)}` : '';
    log(`${event.label}${detailSuffix}`);

    if (!options.callbackUrl || !options.hmacSecret) {
      return;
    }
    try {
      await sendSignedProgress({
        callbackUrl: options.callbackUrl,
        hmacSecret: options.hmacSecret,
        payload: {
          sessionId: context.sessionId,
          runId: context.runId,
          ghRunId: resolvedGhRunId,
          event,
        },
        fetchFn: options.fetchFn,
      });
    } catch {
      // Telemetría de progreso best-effort: nunca debe abortar la ejecución del agente.
    }
  };

  try {
    // 1. Verificar que estamos en una rama de trabajo segura (nunca main/master/baseBranch)
    const activeBranch = await ensureSafeWorkBranch(
      options.workspaceRoot,
      context.baseBranch,
      context.workBranch,
    );

    // 2. Leer guías del repo objetivo (AGENTS.md, CLAUDE.md, README.md)
    const guidelines = loadRepositoryGuidelines(options.workspaceRoot);
    guidelinesRead = guidelines.filesRead;
    log(
      `Rama ${activeBranch} verificada${
        guidelinesRead.length > 0 ? ` — Guías leídas: ${guidelinesRead.join(', ')}` : ''
      }`,
    );

    const systemInstruction = buildAgentSystemPrompt(context, guidelines);
    const history: LlmConversationItem[] = [
      { kind: 'user', text: buildInitialUserPrompt(context) },
    ];

    const activeModelName = context.llmModel ?? options.provider.defaultModel;

    // 3. Bucle agéntico acotado por pasos y timeout
    for (let step = 1; step <= context.maxAgentSteps; step += 1) {
      if (Date.now() > deadline) {
        log(`Tiempo máximo alcanzado en paso ${step}/${context.maxAgentSteps}; cerrando ciclo.`);
        break;
      }

      stepsExecuted = step;
      log(
        `Paso ${step}/${context.maxAgentSteps} · Consultando ${activeModelName} (${options.provider.name}${context.reasoningEffort ? ` · esfuerzo ${context.reasoningEffort}` : ''})`,
      );

      const turnStartMs = Date.now();
      let lastThoughtEmitMs = 0;
      const response = await options.provider.generateTurn({
        model: context.llmModel,
        reasoningEffort: context.reasoningEffort,
        systemInstruction,
        history: compactHistoryForNextTurn(history),
        tools: AGENT_TOOL_DEFINITIONS,
        temperature: 0.2,
        onThoughtDelta: (accumulatedThought) => {
          const now = Date.now();
          if (now - lastThoughtEmitMs < 3000 || accumulatedThought.trim().length === 0) {
            return;
          }
          lastThoughtEmitMs = now;
          void reportProgress({
            kind: 'thought',
            step,
            maxSteps: context.maxAgentSteps,
            label: 'Razonando...',
            detail: truncateDetail(accumulatedThought),
          });
        },
      });
      const turnDurationMs = Date.now() - turnStartMs;

      log(
        `Paso ${step}/${context.maxAgentSteps} · Respuesta en ${(turnDurationMs / 1000).toFixed(1)}s${
          response.toolCalls.length > 0
            ? ` · ${response.toolCalls.length} ${response.toolCalls.length === 1 ? 'herramienta' : 'herramientas'}`
            : ' · respuesta final'
        }`,
      );

      const thoughtSummary = extractThoughtSummaryText(response.thoughtItems);
      const intermediateText =
        response.toolCalls.length > 0 && response.text.trim().length > 0
          ? truncateDetail(response.text)
          : '';
      const reasoningDetail = thoughtSummary || intermediateText || null;

      if (reasoningDetail) {
        await reportProgress({
          kind: 'thought',
          step,
          maxSteps: context.maxAgentSteps,
          label: 'Razonamiento',
          detail: reasoningDetail,
        });
      }

      if (response.thoughtItems && response.thoughtItems.length > 0) {
        for (const thought of response.thoughtItems) {
          history.push(thought);
        }
      }

      if (response.text.trim().length > 0) {
        lastAssistantText = response.text;
        history.push({ kind: 'assistant', text: response.text });
      }

      if (response.toolCalls.length === 0) {
        break;
      }

      // Agrupa todos los `tool_call` del turno antes de sus `tool_result`
      // para preservar la firma `thought_signature` en llamadas paralelas (Gemini)
      // y el mensaje assistant único (proveedores OpenAI-compatibles).
      for (const toolCall of response.toolCalls) {
        history.push({ kind: 'tool_call', call: toolCall });
      }

      for (const toolCall of response.toolCalls) {
        const toolStartMs = Date.now();
        let serializedResult: string;
        let toolError: string | null = null;
        try {
          if (toolCall.name === 'write_file' || toolCall.name === 'replace_in_file') {
            editedSinceLastVerification = true;
            anyFileEdited = true;
          }
          serializedResult = await executeRepoTool(toolCall.name, toolCall.arguments, {
            workspaceRoot: options.workspaceRoot,
            commandTimeoutMs: options.commandTimeoutMs,
            onChecksExecuted: (checks) => {
              latestChecks = checks;
              editedSinceLastVerification = false;
            },
          });
        } catch (error) {
          const errMessage = error instanceof Error ? error.message : String(error);
          toolError = errMessage;
          serializedResult = JSON.stringify({ error: errMessage });
        }
        const toolDurationMs = Date.now() - toolStartMs;
        const toolLabel = formatToolLabel(toolCall.name, toolCall.arguments);
        log(
          `${toolLabel} — ${
            toolError ? `Error tras ${toolDurationMs}ms: ${toolError.slice(0, 120)}` : `${toolDurationMs}ms`
          }`,
        );

        await reportProgress({
          kind: 'tool',
          step,
          maxSteps: context.maxAgentSteps,
          label: toolLabel,
          detail: toolError ? `Error: ${truncateDetail(toolError)}` : null,
        });

        history.push({
          kind: 'tool_result',
          callId: toolCall.id,
          name: toolCall.name,
          result: truncateToolOutput(serializedResult),
        });
      }
    }

    // 4. Asegurar verificación actualizada solo si se editaron archivos desde la última verificación
    let finalChecks: RunnerCheckPayload[];
    if (!editedSinceLastVerification) {
      finalChecks = latestChecks ?? [];
    } else {
      await reportProgress({
        kind: 'verification',
        label: 'Ejecutando verificación final (build, lint y tests)',
      });
      finalChecks = await runRepositoryVerification({
        workspaceRoot: options.workspaceRoot,
        timeoutMs: options.commandTimeoutMs,
      });
    }

    // 5. Parsear resumen estructurado y ejecutar commit + push seguro a workBranch (SIN abrir PR)
    if (anyFileEdited) {
      await reportProgress({
        kind: 'git',
        label: `Guardando commit y subiendo cambios a ${activeBranch}`,
      });
    }
    const parsedSummary = parseFinalAgentResponse(lastAssistantText, activeBranch);
    const gitResult = await commitAndPushWorkBranch({
      workspaceRoot: options.workspaceRoot,
      baseBranch: context.baseBranch,
      workBranch: activeBranch,
      commitMessage: parsedSummary.commitMessage,
      push: options.push ?? true,
    });

    const hasFailedCheck = finalChecks.some((check) => check.status === 'failed');
    const callbackPayload = RunnerCallbackPayloadSchema.parse({
      sessionId: context.sessionId,
      runId: context.runId,
      ghRunId: resolvedGhRunId,
      status: hasFailedCheck ? 'failed' : 'succeeded',
      commitSha: gitResult.commitSha,
      filesChangedCount: gitResult.stats.filesChangedCount,
      additions: gitResult.stats.additions,
      deletions: gitResult.stats.deletions,
      summary: parsedSummary.summary,
      rollingSummary: parsedSummary.rollingSummary ?? context.rollingSummary,
      checks: finalChecks,
      finishedAt: new Date().toISOString(),
    });

    const callbackSent = await dispatchCallbackIfConfigured(callbackPayload);

    return {
      callbackPayload,
      stepsExecuted,
      guidelinesRead,
      committed: gitResult.committed,
      pushed: gitResult.pushed,
      callbackSent,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    await reportProgress({
      kind: 'error',
      label: 'Error en la ejecución del agente',
      detail: truncateDetail(errMsg),
    });
    const failurePayload = RunnerCallbackPayloadSchema.parse({
      sessionId: context.sessionId,
      runId: context.runId,
      ghRunId: resolvedGhRunId,
      status: 'failed',
      commitSha: null,
      filesChangedCount: 0,
      additions: 0,
      deletions: 0,
      summary: `La ejecución del agente falló: ${errMsg}`,
      rollingSummary: context.rollingSummary,
      checks: latestChecks ?? [],
      finishedAt: new Date().toISOString(),
    });

    // Intenta notificar al backend para que la sesión no quede bloqueada en `running`.
    let callbackSent = false;
    try {
      callbackSent = await dispatchCallbackIfConfigured(failurePayload);
    } catch {
      // Preserva el error original en vez de ocultarlo tras un fallo secundario de red.
    }

    return {
      callbackPayload: failurePayload,
      stepsExecuted,
      guidelinesRead,
      committed: false,
      pushed: false,
      callbackSent,
    };
  }
}
