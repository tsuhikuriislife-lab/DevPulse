import { UserRoleSchema, type UserRole } from '@devpulse/shared';
import { SignJWT, jwtVerify } from 'jose';

export interface AuthTokenClaims {
  readonly userId: string;
  readonly githubLogin: string;
  readonly role: UserRole;
}

const JWT_ISSUER = 'devpulse-api';
const JWT_AUDIENCE = 'devpulse-mobile';

export async function signSessionToken(
  claims: AuthTokenClaims,
  secret: string,
  expiresIn: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);

  return new SignJWT({
    login: claims.githubLogin,
    role: claims.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<AuthTokenClaims | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    const userId = payload.sub;
    const githubLogin = typeof payload.login === 'string' ? payload.login : null;
    const roleParsed = UserRoleSchema.safeParse(payload.role);

    if (!userId || !githubLogin || !roleParsed.success) {
      return null;
    }

    return {
      userId,
      githubLogin,
      role: roleParsed.data,
    };
  } catch {
    return null;
  }
}
