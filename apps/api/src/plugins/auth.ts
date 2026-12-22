import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppEnv } from '../config/env.js';
import { HttpError } from '../errors/http-error.js';
import type { DataStore, UserRecord } from '../repositories/types.js';
import { decryptSecret } from '../security/crypto.js';
import { verifySessionToken, type AuthTokenClaims } from '../security/jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthTokenClaims | null;
    rawBody?: Buffer;
  }
}

export function createRequireAuth(env: AppEnv) {
  return async function requireAuth(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new HttpError(401, 'unauthorized', 'Se requiere un token Bearer válido.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const claims = await verifySessionToken(token, env.jwtSecret);
    if (!claims) {
      throw new HttpError(401, 'invalid_token', 'El token de sesión es inválido o ha expirado.');
    }

    request.authUser = claims;
  };
}

export function getAuthenticatedUserId(request: FastifyRequest): string {
  if (!request.authUser) {
    throw new HttpError(401, 'unauthorized', 'Usuario no autenticado.');
  }
  return request.authUser.userId;
}

export async function requireUserWithGithubToken(
  store: DataStore,
  userId: string,
  masterKeyHex: string,
): Promise<{ readonly user: UserRecord; readonly githubAccessToken: string }> {
  const user = await store.findUserById(userId);
  if (!user) {
    throw new HttpError(401, 'user_not_found', 'La cuenta de usuario no existe.');
  }
  if (!user.encryptedGithubToken) {
    throw new HttpError(
      400,
      'github_not_connected',
      'La cuenta no tiene un token de GitHub activo. Vuelve a iniciar sesión.',
    );
  }
  const githubAccessToken = decryptSecret(user.encryptedGithubToken, masterKeyHex);
  return { user, githubAccessToken };
}
