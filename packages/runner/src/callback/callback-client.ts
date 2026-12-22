import { createHmac } from 'node:crypto';
import {
  RunnerCallbackPayloadSchema,
  RunnerContextPackageSchema,
  RunnerProgressPayloadSchema,
  type RunnerCallbackPayload,
  type RunnerContextPackage,
  type RunnerProgressPayload,
} from '@devpulse/shared';

export function signRunnerHmac(payload: string | Buffer, secret: string): string {
  if (secret.trim().length === 0) {
    throw new Error('El secreto HMAC del runner no puede estar vacío.');
  }
  const digest = createHmac('sha256', secret).update(payload).digest('hex');
  return `sha256=${digest}`;
}

export interface SendCallbackOptions {
  readonly callbackUrl: string;
  readonly hmacSecret: string;
  readonly payload: RunnerCallbackPayload;
  readonly fetchFn?: typeof fetch;
}

export async function sendSignedCallback(
  options: SendCallbackOptions,
): Promise<{ readonly status: number; readonly body: string }> {
  const validated = RunnerCallbackPayloadSchema.parse(options.payload);
  const rawBody = JSON.stringify(validated);
  const signature = signRunnerHmac(rawBody, options.hmacSecret);
  const fetchFn = options.fetchFn ?? fetch;

  const response = await fetchFn(options.callbackUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-devpulse-signature': signature,
    },
    body: rawBody,
  });

  const body = await response.text().catch(() => '');
  if (!response.ok) {
    throw new Error(
      `El backend rechazó el callback HMAC (HTTP ${response.status}): ${body.slice(0, 300)}`,
    );
  }

  return { status: response.status, body };
}

export interface SendProgressOptions {
  readonly callbackUrl: string;
  readonly hmacSecret: string;
  readonly payload: RunnerProgressPayload;
  readonly fetchFn?: typeof fetch;
}

export async function sendSignedProgress(
  options: SendProgressOptions,
): Promise<{ readonly status: number; readonly body: string }> {
  const validated = RunnerProgressPayloadSchema.parse(options.payload);
  const rawBody = JSON.stringify(validated);
  const signature = signRunnerHmac(rawBody, options.hmacSecret);
  const fetchFn = options.fetchFn ?? fetch;
  const progressUrl = `${options.callbackUrl.replace(/\/$/, '')}/progress`;

  const response = await fetchFn(progressUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-devpulse-signature': signature,
    },
    body: rawBody,
    signal: AbortSignal.timeout(5000),
  });

  const body = await response.text().catch(() => '');
  if (!response.ok) {
    throw new Error(
      `El backend rechazó el progreso HMAC (HTTP ${response.status}): ${body.slice(0, 200)}`,
    );
  }

  return { status: response.status, body };
}

export interface FetchRunnerContextOptions {
  readonly apiPublicUrl: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly hmacSecret: string;
  readonly fetchFn?: typeof fetch;
}

/**
 * Solicita el paquete de contexto de la sesión al backend firmando
 * `sessionId:runId:timestamp` con HMAC-SHA256 (sin exponer contexto en logs de workflow_dispatch).
 */
export async function fetchRunnerContext(
  options: FetchRunnerContextOptions,
): Promise<RunnerContextPackage> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const canonical = `${options.sessionId}:${options.runId}:${timestamp}`;
  const signature = signRunnerHmac(canonical, options.hmacSecret);
  const baseUrl = options.apiPublicUrl.replace(/\/$/, '');
  const url = `${baseUrl}/webhooks/github-actions/context?sessionId=${encodeURIComponent(options.sessionId)}&runId=${encodeURIComponent(options.runId)}`;
  const fetchFn = options.fetchFn ?? fetch;

  const response = await fetchFn(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-devpulse-timestamp': timestamp,
      'x-devpulse-signature': signature,
    },
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(
      `No se pudo obtener el contexto de la sesión (HTTP ${response.status}): ${errorText.slice(0, 300)}`,
    );
  }

  const json = (await response.json()) as { contextPackage?: unknown };
  return RunnerContextPackageSchema.parse(json.contextPackage ?? json);
}
