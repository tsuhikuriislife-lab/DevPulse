import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_LLM_PROVIDER,
  RunnerContextPackageSchema,
  validateWorkBranchName,
  type RunnerContextPackage,
} from '@devpulse/shared';
import { fetchRunnerContext } from './callback/callback-client.js';
import { runAgentSession } from './engine/agent-loop.js';
import { createLlmProvider } from './providers/factory.js';

export interface RunnerCliOptions {
  readonly mode: 'help' | 'version' | 'dry-run' | 'run';
  readonly contextJson?: string;
  readonly contextFile?: string;
  readonly fetchContext?: boolean;
  readonly sessionId?: string;
  readonly runId?: string;
  readonly apiUrl?: string;
  readonly callbackUrl?: string;
  readonly repoDir?: string;
  readonly push: boolean;
}

export function parseRunnerArgs(argv: readonly string[]): RunnerCliOptions {
  let mode: RunnerCliOptions['mode'] = 'run';
  let contextJson: string | undefined;
  let contextFile: string | undefined;
  let fetchContext = false;
  let sessionId: string | undefined;
  let runId: string | undefined;
  let apiUrl: string | undefined;
  let callbackUrl: string | undefined;
  let repoDir: string | undefined;
  let push = true;

  const consumeNext = (flag: string, index: number): string => {
    const next = argv[index + 1];
    if (!next) {
      throw new Error(`El parámetro ${flag} requiere un valor.`);
    }
    return next;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--help':
      case '-h':
        return { mode: 'help', push };
      case '--version':
      case '-v':
        return { mode: 'version', push };
      case '--dry-run':
        mode = 'dry-run';
        break;
      case '--fetch-context':
        fetchContext = true;
        break;
      case '--no-push':
        push = false;
        break;
      case '--context':
        contextJson = consumeNext('--context', index);
        index += 1;
        break;
      case '--context-file':
        contextFile = consumeNext('--context-file', index);
        index += 1;
        break;
      case '--session-id':
        sessionId = consumeNext('--session-id', index);
        index += 1;
        break;
      case '--run-id':
        runId = consumeNext('--run-id', index);
        index += 1;
        break;
      case '--api-url':
        apiUrl = consumeNext('--api-url', index);
        index += 1;
        break;
      case '--callback-url':
        callbackUrl = consumeNext('--callback-url', index);
        index += 1;
        break;
      case '--repo-dir':
        repoDir = consumeNext('--repo-dir', index);
        index += 1;
        break;
    }
  }

  return {
    mode,
    contextJson,
    contextFile,
    fetchContext,
    sessionId,
    runId,
    apiUrl,
    callbackUrl,
    repoDir,
    push,
  };
}

export function validateRunnerContext(rawJson: string): RunnerContextPackage {
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawJson);
  } catch (error) {
    throw new Error('El JSON de contexto recibido por el runner no es válido.', { cause: error });
  }

  const context = RunnerContextPackageSchema.parse(parsedUnknown);
  const branchCheck = validateWorkBranchName(context.workBranch, context.baseBranch);
  if (!branchCheck.valid) {
    throw new Error(branchCheck.reason);
  }

  return context;
}

export function formatRunnerHelp(): string {
  return [
    'devpulse-runner (v0.2.0 — Fase 2)',
    `Proveedor por defecto: ${DEFAULT_LLM_PROVIDER} (${DEFAULT_GEMINI_MODEL})`,
    '',
    'Uso:',
    '  devpulse-runner --context-file ./context.json --repo-dir . [--no-push]',
    '  devpulse-runner --fetch-context --session-id <uuid> --run-id <uuid> --api-url <url> --callback-url <url>',
    '  devpulse-runner --dry-run --context \'<JSON>\'',
    '  devpulse-runner --help | --version',
  ].join('\n');
}

async function resolveContext(
  options: RunnerCliOptions,
  hmacSecret: string | undefined,
): Promise<RunnerContextPackage> {
  if (options.contextJson) {
    return validateRunnerContext(options.contextJson);
  }

  if (options.contextFile) {
    const raw = fs.readFileSync(path.resolve(options.contextFile), 'utf8');
    return validateRunnerContext(raw);
  }

  if (options.fetchContext) {
    const sessionId = options.sessionId ?? process.env.DEVPULSE_SESSION_ID;
    const runId = options.runId ?? process.env.DEVPULSE_RUN_ID;
    const apiUrl = options.apiUrl ?? process.env.DEVPULSE_API_URL;
    if (!sessionId || !runId || !apiUrl || !hmacSecret) {
      throw new Error(
        'Modo --fetch-context requiere --session-id, --run-id, --api-url (o DEVPULSE_API_URL) y DEVPULSE_WEBHOOK_HMAC_SECRET.',
      );
    }
    return fetchRunnerContext({ apiPublicUrl: apiUrl, sessionId, runId, hmacSecret });
  }

  throw new Error('Debes indicar --context, --context-file o --fetch-context.');
}

function resolveProviderApiKey(provider: RunnerContextPackage['llmProvider']): string {
  const generic = process.env.LLM_API_KEY?.trim();
  if (generic) {
    return generic;
  }

  switch (provider) {
    case 'gemini':
      return process.env.GEMINI_API_KEY?.trim() ?? '';
    case 'openrouter':
      return process.env.OPENROUTER_API_KEY?.trim() ?? '';
    case 'groq':
      return process.env.GROQ_API_KEY?.trim() ?? '';
    case 'openai':
      return process.env.OPENAI_API_KEY?.trim() ?? '';
    case 'anthropic':
      return process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  }
}

export async function runCli(argv: readonly string[]): Promise<number> {
  const options = parseRunnerArgs(argv);

  if (options.mode === 'help') {
    console.log(formatRunnerHelp());
    return 0;
  }

  if (options.mode === 'version') {
    console.log('0.2.0');
    return 0;
  }

  const hmacSecret =
    process.env.DEVPULSE_WEBHOOK_HMAC_SECRET?.trim() || process.env.WEBHOOK_HMAC_SECRET?.trim();
  const context = await resolveContext(options, hmacSecret);

  if (options.mode === 'dry-run') {
    console.log(
      JSON.stringify({
        ok: true,
        sessionId: context.sessionId,
        runId: context.runId,
        workBranch: context.workBranch,
        llmProvider: context.llmProvider,
        llmModel: context.llmModel ?? DEFAULT_GEMINI_MODEL,
      }),
    );
    return 0;
  }

  const apiKey = resolveProviderApiKey(context.llmProvider);
  const provider = createLlmProvider({
    provider: context.llmProvider,
    apiKey,
    model: context.llmModel ?? process.env.DEFAULT_LLM_MODEL,
  });

  const timeoutMsRaw = Number.parseInt(process.env.RUNNER_TIMEOUT_MS ?? '', 10);
  const callbackUrl = options.callbackUrl ?? process.env.DEVPULSE_CALLBACK_URL?.trim();

  const result = await runAgentSession({
    workspaceRoot: path.resolve(options.repoDir ?? process.cwd()),
    context,
    provider,
    push: options.push,
    timeoutMs: Number.isNaN(timeoutMsRaw) ? undefined : timeoutMsRaw,
    callbackUrl,
    hmacSecret,
  });

  if (result.callbackPayload.status === 'failed') {
    console.error(`[devpulse-runner] ${result.callbackPayload.summary}`);
  }

  console.log(
    JSON.stringify({
      status: result.callbackPayload.status,
      commitSha: result.callbackPayload.commitSha,
      filesChangedCount: result.callbackPayload.filesChangedCount,
      stepsExecuted: result.stepsExecuted,
      pushed: result.pushed,
      callbackSent: result.callbackSent,
      ...(result.callbackPayload.status === 'failed'
        ? { error: result.callbackPayload.summary }
        : {}),
    }),
  );

  return result.callbackPayload.status === 'succeeded' ? 0 : 1;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('cli.ts') || process.argv[1].endsWith('cli.js'));

if (isDirectExecution) {
  runCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[devpulse-runner] ${message}`);
      process.exitCode = 1;
    });
}
