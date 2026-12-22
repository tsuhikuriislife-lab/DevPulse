import { DEFAULT_GEMINI_MODEL, DEFAULT_LLM_PROVIDER, LlmProviderSchema } from '@devpulse/shared';
import { z } from 'zod';

const DEV_FALLBACK_JWT_SECRET = 'devpulse-local-jwt-secret-change-in-production-32bytes';
const DEV_FALLBACK_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const DEV_FALLBACK_WEBHOOK_SECRET = 'devpulse-local-webhook-hmac-secret-change-me';

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGIN: z.string().trim().default('*'),
  API_PUBLIC_URL: z.string().trim().min(1).default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .trim()
    .min(1)
    .default('postgresql://devpulse:devpulse@localhost:5432/devpulse'),
  JWT_SECRET: z.string().trim().optional(),
  JWT_EXPIRES_IN: z.string().trim().min(1).default('7d'),
  BYOK_ENCRYPTION_KEY: z.string().trim().optional(),
  WEBHOOK_HMAC_SECRET: z.string().trim().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().trim().optional(),
  ALLOWED_GITHUB_LOGINS: z.string().optional().default(''),
  GITHUB_OAUTH_CLIENT_ID: z.string().trim().optional().default(''),
  GITHUB_OAUTH_CLIENT_SECRET: z.string().trim().optional().default(''),
  GITHUB_APP_ID: z.string().trim().optional().default(''),
  GITHUB_APP_PRIVATE_KEY: z.string().optional().default(''),
  DEFAULT_LLM_PROVIDER: LlmProviderSchema.default(DEFAULT_LLM_PROVIDER),
  DEFAULT_LLM_MODEL: z.string().trim().min(1).default(DEFAULT_GEMINI_MODEL),
  MAX_AGENT_STEPS: z.coerce.number().int().min(1).max(40).default(15),
  EXPO_ACCESS_TOKEN: z.string().trim().optional().default(''),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10000).default(120),
});

export interface AppEnv {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly corsOrigin: string;
  readonly apiPublicUrl: string;
  readonly databaseUrl: string;
  readonly jwtSecret: string;
  readonly jwtExpiresIn: string;
  readonly byokEncryptionKey: string;
  readonly webhookHmacSecret: string;
  readonly githubWebhookSecret: string;
  readonly allowedGithubLogins: readonly string[];
  readonly githubOauthClientId: string;
  readonly githubOauthClientSecret: string;
  readonly githubAppId: string;
  readonly githubAppPrivateKey: string;
  readonly defaultLlmProvider: z.infer<typeof LlmProviderSchema>;
  readonly defaultLlmModel: string;
  readonly maxAgentSteps: number;
  readonly expoAccessToken: string;
  readonly rateLimitMax: number;
}

export function parseCsvLogins(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

function resolveSecret(
  value: string | undefined,
  fallback: string,
  envName: string,
  isProduction: boolean,
): string {
  const normalized = value?.trim();
  if (normalized && normalized.length > 0) {
    return normalized;
  }
  if (isProduction) {
    throw new Error(`La variable de entorno ${envName} es obligatoria en producción.`);
  }
  return fallback;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = RawEnvSchema.parse(source);
  const isProd = parsed.NODE_ENV === 'production';

  const jwtSecret = resolveSecret(parsed.JWT_SECRET, DEV_FALLBACK_JWT_SECRET, 'JWT_SECRET', isProd);
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET debe tener al menos 32 caracteres.');
  }

  const byokEncryptionKey = resolveSecret(
    parsed.BYOK_ENCRYPTION_KEY,
    DEV_FALLBACK_ENCRYPTION_KEY,
    'BYOK_ENCRYPTION_KEY',
    isProd,
  );
  if (!/^[0-9a-fA-F]{64}$/.test(byokEncryptionKey)) {
    throw new Error('BYOK_ENCRYPTION_KEY debe ser una clave hexadecimal de 64 caracteres (32 bytes).');
  }

  const webhookHmacSecret = resolveSecret(
    parsed.WEBHOOK_HMAC_SECRET,
    DEV_FALLBACK_WEBHOOK_SECRET,
    'WEBHOOK_HMAC_SECRET',
    isProd,
  );

  const githubWebhookSecret = resolveSecret(
    parsed.GITHUB_WEBHOOK_SECRET,
    webhookHmacSecret,
    'GITHUB_WEBHOOK_SECRET',
    isProd,
  );

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    corsOrigin: parsed.CORS_ORIGIN,
    apiPublicUrl: parsed.API_PUBLIC_URL,
    databaseUrl: parsed.DATABASE_URL,
    jwtSecret,
    jwtExpiresIn: parsed.JWT_EXPIRES_IN,
    byokEncryptionKey,
    webhookHmacSecret,
    githubWebhookSecret,
    allowedGithubLogins: parseCsvLogins(parsed.ALLOWED_GITHUB_LOGINS),
    githubOauthClientId: parsed.GITHUB_OAUTH_CLIENT_ID,
    githubOauthClientSecret: parsed.GITHUB_OAUTH_CLIENT_SECRET,
    githubAppId: parsed.GITHUB_APP_ID,
    githubAppPrivateKey: parsed.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n'),
    defaultLlmProvider: parsed.DEFAULT_LLM_PROVIDER,
    defaultLlmModel: parsed.DEFAULT_LLM_MODEL,
    maxAgentSteps: parsed.MAX_AGENT_STEPS,
    expoAccessToken: parsed.EXPO_ACCESS_TOKEN,
    rateLimitMax: parsed.RATE_LIMIT_MAX,
  };
}
