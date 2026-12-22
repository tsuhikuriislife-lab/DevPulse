import {
  RunnerCallbackPayloadSchema,
  RunnerContextPackageSchema,
  type RunnerCallbackPayload,
  type RunnerCheckPayload,
  type RunnerContextPackage,
} from '@devpulse/shared';
import { sendSignedCallback } from '../callback/callback-client.js';
import { commitAndPushWorkBranch, ensureSafeWorkBranch } from '../git/git-ops.js';
import {
  buildAgentSystemPrompt,
  buildInitialUserPrompt,
  loadRepositoryGuidelines,
  parseFinalAgentResponse,
} from '../prompt/system-prompt.js';
import type { LlmConversationItem, LlmProvider } from '../providers/types.js';
import { AGENT_TOOL_DEFINITIONS, executeRepoTool } from '../tools/repo-tools.js';
import { runRepositoryVerification } from '../tools/verifier.js';

const DEFAULT_RUNNER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_TOOL_OUTPUT_CHARS = 12_000;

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
  let lastAssistantText = '';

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

  try {
    // 1. Verificar que estamos en una rama de trabajo segura (nunca main/master/baseBranch)
    const activeBranch = await ensureSafeWorkBranch(
      options.workspaceRoot,
      context.baseBranch,
      context.workBranch,
    );
    log(`Rama de trabajo verificada: ${activeBranch}`);

    // 2. Leer guías del repo objetivo (AGENTS.md, CLAUDE.md, README.md)
    const guidelines = loadRepositoryGuidelines(options.workspaceRoot);
    guidelinesRead = guidelines.filesRead;
    if (guidelinesRead.length > 0) {
      log(`Guías cargadas del repositorio: ${guidelinesRead.join(', ')}`);
    }

    const systemInstruction = buildAgentSystemPrompt(context, guidelines);
    const history: LlmConversationItem[] = [
      { kind: 'user', text: buildInitialUserPrompt(context) },
    ];

    // 3. Bucle agéntico acotado por pasos y timeout
    for (let step = 1; step <= context.maxAgentSteps; step += 1) {
      if (Date.now() > deadline) {
        log('Tiempo máximo de ejecución alcanzado; cerrando ciclo del agente.');
        break;
      }

      stepsExecuted = step;
      log(
        `Paso ${step}/${context.maxAgentSteps} (${options.provider.name}:${context.llmModel ?? options.provider.defaultModel}${context.reasoningEffort ? ` · esfuerzo=${context.reasoningEffort}` : ''})`,
      );

      const response = await options.provider.generateTurn({
        model: context.llmModel,
        reasoningEffort: context.reasoningEffort,
        systemInstruction,
        history,
        tools: AGENT_TOOL_DEFINITIONS,
        temperature: 0.2,
      });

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

      for (const toolCall of response.toolCalls) {
        history.push({ kind: 'tool_call', call: toolCall });

        let serializedResult: string;
        try {
          if (toolCall.name === 'write_file' || toolCall.name === 'replace_in_file') {
            editedSinceLastVerification = true;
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
          serializedResult = JSON.stringify({ error: errMessage });
        }

        history.push({
          kind: 'tool_result',
          callId: toolCall.id,
          name: toolCall.name,
          result: truncateToolOutput(serializedResult),
        });
      }
    }

    // 4. Asegurar verificación actualizada (build/lint/test) tras los últimos cambios
    const finalChecks: RunnerCheckPayload[] =
      latestChecks && !editedSinceLastVerification
        ? latestChecks
        : await runRepositoryVerification({
            workspaceRoot: options.workspaceRoot,
            timeoutMs: options.commandTimeoutMs,
          });

    // 5. Parsear resumen estructurado y ejecutar commit + push seguro a workBranch (SIN abrir PR)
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
      ghRunId: options.ghRunId ?? process.env.GITHUB_RUN_ID ?? null,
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
    log(`Error durante la ejecución: ${errMsg}`);
    const failurePayload = RunnerCallbackPayloadSchema.parse({
      sessionId: context.sessionId,
      runId: context.runId,
      ghRunId: options.ghRunId ?? process.env.GITHUB_RUN_ID ?? null,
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
