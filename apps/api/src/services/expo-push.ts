import type { CheckResult, RunStatus } from '@devpulse/shared';

const EXPO_PUSH_API_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

export interface ExpoPushMessage {
  readonly to: string;
  readonly title: string;
  readonly body: string;
  readonly data?: Record<string, unknown>;
}

export interface ExpoPushResult {
  readonly sent: boolean;
  readonly reason?: string;
}

export interface ExpoPushService {
  send(message: ExpoPushMessage): Promise<ExpoPushResult>;
}

export function isValidExpoPushToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && EXPO_TOKEN_REGEX.test(token.trim());
}

export function buildRunNotificationPayload(params: {
  readonly pushToken: string;
  readonly sessionId: string;
  readonly repoFullName: string;
  readonly workBranch: string;
  readonly runStatus: Extract<RunStatus, 'succeeded' | 'failed'>;
  readonly checks: readonly Pick<CheckResult, 'name' | 'status'>[];
}): ExpoPushMessage {
  const failedChecks = params.checks.filter((check) => check.status === 'failed');
  const needsFix = params.runStatus === 'failed' || failedChecks.length > 0;

  return {
    to: params.pushToken,
    title: needsFix
      ? `DevPulse · Requiere revisión (${params.repoFullName})`
      : `DevPulse · Cambios listos (${params.repoFullName})`,
    body: needsFix
      ? `La ejecución en ${params.workBranch} terminó con fallos (${failedChecks.map((c) => c.name).join(', ') || 'runner'}).`
      : `Nueva iteración completada en ${params.workBranch}. Toca para revisar el diff.`,
    data: {
      sessionId: params.sessionId,
      workBranch: params.workBranch,
      status: needsFix ? 'needs_fix' : 'ready_for_review',
    },
  };
}

export class HttpExpoPushService implements ExpoPushService {
  private readonly accessToken: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: { readonly accessToken?: string; readonly fetchFn?: typeof fetch } = {}) {
    this.accessToken = options.accessToken?.trim() ?? '';
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async send(message: ExpoPushMessage): Promise<ExpoPushResult> {
    if (!isValidExpoPushToken(message.to)) {
      return { sent: false, reason: 'invalid_expo_push_token' };
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    if (this.accessToken.length > 0) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    try {
      const response = await this.fetchFn(EXPO_PUSH_API_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: message.to,
          sound: 'default',
          title: message.title,
          body: message.body,
          data: message.data ?? {},
        }),
      });

      if (!response.ok) {
        return { sent: false, reason: `expo_push_http_${response.status}` };
      }

      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'expo_push_network_error';
      return { sent: false, reason };
    }
  }
}
