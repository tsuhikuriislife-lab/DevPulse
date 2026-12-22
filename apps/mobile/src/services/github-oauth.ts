import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { UserProfile } from '@devpulse/shared';

WebBrowser.maybeCompleteAuthSession();

export interface GithubOAuthSessionResult {
  readonly token: string;
  readonly user: UserProfile;
}

export function getAppReturnUrl(): string {
  return Linking.createURL('auth/callback');
}

export function getGithubOAuthRedirectUri(apiBaseUrl: string): string {
  return `${apiBaseUrl.replace(/\/$/, '')}/auth/github/callback`;
}

function encodeBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateTicket(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
  let result = '';
  for (let i = 0; i < 32; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Flujo GitHub OAuth con ticket de polling:
 * 1. Abre GitHub en el navegador del sistema enviando un `ticket` aleatorio en `state`.
 * 2. Al autorizar, `apps/api` intercambia el `code` en `/auth/github/callback` y guarda la sesión bajo ese ticket.
 * 3. Al volver (o cerrar la pestaña), la app reclama `{ token, user }` en `/auth/github/result?ticket=...`.
 * Esto funciona al 100% en Expo Go y Android Chrome sin depender de redirecciones `exp://`.
 */
export async function startGithubOAuthFlow(
  clientId: string,
  apiBaseUrl: string,
): Promise<GithubOAuthSessionResult | null> {
  const cleanClientId = clientId.trim();
  if (cleanClientId.length === 0) {
    throw new Error(
      'Falta EXPO_PUBLIC_GITHUB_CLIENT_ID en las variables de entorno de la app móvil.',
    );
  }

  const baseUrl = apiBaseUrl.replace(/\/$/, '');
  const appReturnUrl = getAppReturnUrl();
  const redirectUri = getGithubOAuthRedirectUri(baseUrl);
  const ticket = generateTicket();
  const statePayload = JSON.stringify({ returnUrl: appReturnUrl, ticket });

  const params = new URLSearchParams({
    client_id: cleanClientId,
    redirect_uri: redirectUri,
    scope: 'repo read:user',
    state: encodeBase64Url(statePayload),
  });
  const authUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
  console.log('[DevPulse OAuth] client_id:', cleanClientId, 'redirect_uri:', redirectUri);

  await WebBrowser.openBrowserAsync(authUrl);

  // Cuando el usuario vuelve o cierra la pestaña, consultamos si el backend ya completó el OAuth
  const pollUrl = `${baseUrl}/auth/github/result?ticket=${encodeURIComponent(ticket)}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await fetch(pollUrl, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as {
        status?: 'pending' | 'ready' | 'error';
        token?: string;
        user?: UserProfile;
        error?: string;
      };
      if (data.status === 'ready' && data.token && data.user) {
        return { token: data.token, user: data.user };
      }
      if (data.status === 'error') {
        throw new Error(data.error ?? 'Error al autenticar con GitHub.');
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  return null;
}
