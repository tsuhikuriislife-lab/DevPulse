import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CheckName, RunnerCheckPayload } from '@devpulse/shared';

const execFileAsync = promisify(execFile);

const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const MAX_EXCERPT_CHARS = 3500;
const MAX_BUFFER_BYTES = 2 * 1024 * 1024;

export interface VerificationRunOptions {
  readonly workspaceRoot: string;
  readonly checks?: readonly CheckName[];
  readonly timeoutMs?: number;
}

interface PackageJsonScripts {
  readonly scripts?: Record<string, string>;
}

function readPackageScripts(workspaceRoot: string): Record<string, string> {
  const pkgPath = path.join(workspaceRoot, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as PackageJsonScripts;
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

function resolveScriptForCheck(
  check: CheckName,
  scripts: Record<string, string>,
): string | null {
  switch (check) {
    case 'build':
      if (scripts.build) return 'build';
      if (scripts.typecheck) return 'typecheck';
      return null;
    case 'lint':
      if (scripts.lint) return 'lint';
      if (scripts.typecheck && scripts.build) return 'typecheck';
      return null;
    case 'test':
      if (scripts.test) return 'test';
      return null;
  }
}

/**
 * Extrae las líneas más útiles de un fallo de compilación, lint o tests para mostrar
 * en una pantalla móvil de 390px sin ruido de banners ni stack traces kilométricos.
 */
export function extractReadableErrorExcerpt(stdout: string, stderr: string): string {
  const combined = [stderr.trim(), stdout.trim()].filter((part) => part.length > 0).join('\n');
  if (combined.length === 0) {
    return 'El comando falló sin salida en consola.';
  }

  const lines = combined
    .split(/\r?\n/)
    .map((line) => line.replace(/\x1b\[[0-9;]*m/g, '').trimEnd())
    .filter((line) => line.trim().length > 0);

  const errorLineIdx = lines.findIndex((line) =>
    /(FAIL|ERROR|AssertionError|Expected|error TS\d+|✗|×|not ok)/i.test(line),
  );

  const selected =
    errorLineIdx >= 0
      ? lines.slice(Math.max(0, errorLineIdx - 2), errorLineIdx + 18)
      : lines.slice(-20);

  const joined = selected.join('\n');
  return joined.length > MAX_EXCERPT_CHARS ? `${joined.slice(0, MAX_EXCERPT_CHARS)}…` : joined;
}

async function runNpmScript(
  workspaceRoot: string,
  scriptName: string,
  timeoutMs: number,
): Promise<{ readonly passed: boolean; readonly stdout: string; readonly stderr: string }> {
  if (!/^[a-zA-Z0-9:_-]+$/.test(scriptName)) {
    throw new Error(`Nombre de script npm inválido: "${scriptName}".`);
  }

  const command = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'npm';
  const args =
    process.platform === 'win32'
      ? ['/d', '/s', '/c', 'npm.cmd', 'run', scriptName]
      : ['run', scriptName];

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: workspaceRoot,
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER_BYTES,
      env: {
        ...process.env,
        CI: 'true',
      },
    });
    return { passed: true, stdout, stderr };
  } catch (error) {
    const execErr = error as { stdout?: string; stderr?: string; message?: string };
    return {
      passed: false,
      stdout: execErr.stdout ?? '',
      stderr: execErr.stderr ?? execErr.message ?? 'Error al ejecutar verificación.',
    };
  }
}

export async function runRepositoryVerification(
  options: VerificationRunOptions,
): Promise<RunnerCheckPayload[]> {
  const scripts = readPackageScripts(options.workspaceRoot);
  const requestedChecks: readonly CheckName[] = options.checks ?? ['build', 'lint', 'test'];
  const timeoutMs = options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  const results: RunnerCheckPayload[] = [];

  for (const checkName of requestedChecks) {
    const scriptName = resolveScriptForCheck(checkName, scripts);
    if (!scriptName) {
      results.push({
        name: checkName,
        status: 'skipped',
        errorExcerpt: null,
        logUrl: null,
      });
      continue;
    }

    const outcome = await runNpmScript(options.workspaceRoot, scriptName, timeoutMs);
    results.push({
      name: checkName,
      status: outcome.passed ? 'passed' : 'failed',
      errorExcerpt: outcome.passed ? null : extractReadableErrorExcerpt(outcome.stdout, outcome.stderr),
      logUrl: null,
    });
  }

  return results;
}
