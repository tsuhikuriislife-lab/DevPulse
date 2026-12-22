import { GithubAuthRequestSchema, UpdateSettingsRequestSchema } from '@devpulse/shared';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';
import { HttpError } from '../errors/http-error.js';
import { createRequireAuth, getAuthenticatedUserId } from '../plugins/auth.js';
import { toUserProfile, type DataStore } from '../repositories/types.js';
import { encryptSecret, extractSecretLastFour } from '../security/crypto.js';
import { signSessionToken } from '../security/jwt.js';
import type { GithubClient } from '../services/github-client.js';

export interface AuthRoutesDeps {
  readonly env: AppEnv;
  readonly store: DataStore;
  readonly githubClient: GithubClient;
}

interface PendingOAuthResult {
  readonly status: 'ready' | 'error';
  readonly token?: string;
  readonly user?: ReturnType<typeof toUserProfile>;
  readonly error?: string;
  readonly expiresAt: number;
}

const OAUTH_TICKET_TTL_MS = 5 * 60 * 1000;
const pendingOAuthResults = new Map<string, PendingOAuthResult>();

function pruneExpiredOAuthTickets(): void {
  const now = Date.now();
  for (const [key, value] of pendingOAuthResults) {
    if (value.expiresAt <= now) {
      pendingOAuthResults.delete(key);
    }
  }
}

async function completeOAuthCodeExchange(
  deps: AuthRoutesDeps,
  code: string,
  redirectUri?: string,
): Promise<{ readonly token: string; readonly user: ReturnType<typeof toUserProfile> }> {
  const identity = await deps.githubClient.exchangeOAuthCode(code, redirectUri);

  const normalizedLogin = identity.githubLogin.toLowerCase();
  const allowlist = deps.env.allowedGithubLogins;
  if (allowlist.length > 0 && !allowlist.includes(normalizedLogin)) {
    throw new HttpError(
      403,
      'github_login_not_allowed',
      `La cuenta @${identity.githubLogin} no está autorizada en esta instancia privada de DevPulse.`,
    );
  }

  const encryptedGithubToken = encryptSecret(identity.accessToken, deps.env.byokEncryptionKey);
  const isOwner = allowlist.length > 0 && allowlist[0] === normalizedLogin;

  const user = await deps.store.upsertUserFromGithub({
    githubUserId: identity.githubUserId,
    githubLogin: identity.githubLogin,
    avatarUrl: identity.avatarUrl,
    role: isOwner ? 'owner' : 'member',
    encryptedGithubToken,
  });

  const token = await signSessionToken(
    {
      userId: user.id,
      githubLogin: user.githubLogin,
      role: user.role,
    },
    deps.env.jwtSecret,
    deps.env.jwtExpiresIn,
  );

  return { token, user: toUserProfile(user) };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRoutesDeps,
): Promise<void> {
  const requireAuth = createRequireAuth(deps.env);

  /**
   * Callback HTTP estándar para GitHub OAuth.
   * Intercambia el `code` en el servidor, guarda el resultado por `ticket` (TTL 5 min)
   * y muestra una confirmación clara para que la app móvil complete el login incluso si
   * Android Chrome bloquea la redirección automática a `exp://`.
   */
  app.get('/auth/github/callback', async (request, reply) => {
    pruneExpiredOAuthTickets();
    const query = request.query as { code?: string; state?: string; error?: string };
    const code = typeof query.code === 'string' ? query.code : '';
    const state = typeof query.state === 'string' ? query.state : '';

    let returnBase = 'devpulse://auth/callback';
    let ticket: string | null = null;
    if (state.length > 0) {
      try {
        const decoded = Buffer.from(state, 'base64url').toString('utf8');
        if (decoded.startsWith('{')) {
          const parsed = JSON.parse(decoded) as { returnUrl?: string; ticket?: string };
          if (typeof parsed.returnUrl === 'string' && /^(exp|devpulse|exps):\/\//i.test(parsed.returnUrl)) {
            returnBase = parsed.returnUrl;
          }
          if (typeof parsed.ticket === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(parsed.ticket)) {
            ticket = parsed.ticket;
          }
        } else if (/^(exp|devpulse|exps):\/\//i.test(decoded)) {
          returnBase = decoded;
        }
      } catch {
        // Ignora state malformado
      }
    }

    if (ticket && code) {
      try {
        const redirectUri = `${deps.env.apiPublicUrl.replace(/\/$/, '')}/auth/github/callback`;
        const session = await completeOAuthCodeExchange(deps, code, redirectUri);
        pendingOAuthResults.set(ticket, {
          status: 'ready',
          token: session.token,
          user: session.user,
          expiresAt: Date.now() + OAUTH_TICKET_TTL_MS,
        });

        const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Conectado a DevPulse</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#F9F9F9; color:#1A1C1C; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { background:#FFFFFF; border:1px solid #E2E2E2; border-radius:14px; padding:28px 24px; max-width:360px; width:100%; text-align:center; }
    .badge { display:inline-block; background:#DCFCE7; color:#14532D; font-weight:600; font-size:12px; padding:4px 12px; border-radius:9999px; margin-bottom:12px; }
    h1 { font-size:20px; margin:0 0 8px; }
    p { font-size:14px; color:#5D5F5F; margin:0 0 18px; line-height:1.45; }
    a { display:inline-block; background:#95002A; color:#FFFFFF; text-decoration:none; font-weight:600; padding:12px 20px; border-radius:10px; }
    .hint { font-size:12px; color:#5D5F5F; margin-top:14px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Conectado</div>
    <h1>¡Hola, @${escapeHtml(session.user.githubLogin)}!</h1>
    <p>Tu cuenta de GitHub ya quedó autorizada en DevPulse. Ya puedes cerrar esta ventana y volver a la app.</p>
    <a href="${escapeHtml(returnBase)}">Volver a DevPulse</a>
    <div class="hint">Si el botón no abre la app, simplemente cierra esta pestaña (X).</div>
  </div>
</body>
</html>`;
        return reply.type('text/html; charset=utf-8').send(html);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Error al autenticar con GitHub.';
        pendingOAuthResults.set(ticket, {
          status: 'error',
          error: message,
          expiresAt: Date.now() + OAUTH_TICKET_TTL_MS,
        });
        return reply
          .status(400)
          .type('text/html; charset=utf-8')
          .send(`<!DOCTYPE html><html lang="es"><body style="font-family:system-ui;padding:24px;"><h1>Error de autenticación</h1><p>${escapeHtml(message)}</p><p>Cierra esta pestaña y vuelve a DevPulse.</p></body></html>`);
      }
    }

    const separator = returnBase.includes('?') ? '&' : '?';
    const targetUrl = code
      ? `${returnBase}${separator}code=${encodeURIComponent(code)}`
      : `${returnBase}${separator}error=${encodeURIComponent(query.error ?? 'missing_code')}`;

    const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Volviendo a DevPulse…</title></head>
<body style="font-family:system-ui;text-align:center;padding:32px;">
  <h1>Autorización completada</h1>
  <p><a href="${escapeHtml(targetUrl)}">Abrir DevPulse</a></p>
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;
    return reply.type('text/html; charset=utf-8').send(html);
  });

  app.get('/auth/github/result', async (request) => {
    pruneExpiredOAuthTickets();
    const query = request.query as { ticket?: string };
    const ticket = typeof query.ticket === 'string' ? query.ticket : '';
    if (!ticket) {
      throw new HttpError(400, 'missing_ticket', 'Falta el parámetro ticket.');
    }

    const entry = pendingOAuthResults.get(ticket);
    if (!entry) {
      return { status: 'pending' as const };
    }

    pendingOAuthResults.delete(ticket);
    if (entry.status === 'error') {
      return { status: 'error' as const, error: entry.error ?? 'Error de autenticación.' };
    }

    return {
      status: 'ready' as const,
      token: entry.token!,
      user: entry.user!,
    };
  });

  app.post('/auth/github', async (request, reply) => {
    const body = GithubAuthRequestSchema.parse(request.body);
    const result = await completeOAuthCodeExchange(deps, body.code, body.redirectUri);
    return reply.status(200).send(result);
  });

  app.get('/me', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const user = await deps.store.findUserById(userId);
    if (!user) {
      throw new HttpError(404, 'user_not_found', 'Usuario no encontrado.');
    }
    return { user: toUserProfile(user) };
  });

  app.patch('/me/settings', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const body = UpdateSettingsRequestSchema.parse(request.body);

    const patch: {
      expoPushToken?: string | null;
      llmProvider?: typeof body.llmProvider;
      encryptedLlmKey?: string | null;
      llmKeyLastFour?: string | null;
    } = {};

    if (body.expoPushToken !== undefined) {
      patch.expoPushToken = body.expoPushToken;
    }
    if (body.llmProvider !== undefined) {
      patch.llmProvider = body.llmProvider;
    }
    if (body.llmApiKey !== undefined) {
      if (body.llmApiKey === null) {
        patch.encryptedLlmKey = null;
        patch.llmKeyLastFour = null;
      } else {
        patch.encryptedLlmKey = encryptSecret(body.llmApiKey, deps.env.byokEncryptionKey);
        patch.llmKeyLastFour = extractSecretLastFour(body.llmApiKey);
      }
    }

    const updated = await deps.store.updateUserSettings(userId, patch);
    if (!updated) {
      throw new HttpError(404, 'user_not_found', 'Usuario no encontrado.');
    }

    return { user: toUserProfile(updated) };
  });
}
