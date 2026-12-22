import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, extractSecretLastFour } from '../src/security/crypto.js';
import { signHmacSha256, verifyHmacSha256 } from '../src/security/hmac.js';
import { signSessionToken, verifySessionToken } from '../src/security/jwt.js';

const TEST_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_JWT_SECRET = 'super-secret-jwt-key-for-devpulse-testing-32chars';

describe('AES-256-GCM BYOK encryption', () => {
  it('encrypts with random IVs and decrypts back to original plaintext', () => {
    const apiKey = 'AIzaSyDevPulseTestKey9kL2';
    const first = encryptSecret(apiKey, TEST_MASTER_KEY);
    const second = encryptSecret(apiKey, TEST_MASTER_KEY);

    expect(first).not.toBe(second);
    expect(first.startsWith('v1:')).toBe(true);
    expect(first).not.toContain(apiKey);
    expect(decryptSecret(first, TEST_MASTER_KEY)).toBe(apiKey);
    expect(decryptSecret(second, TEST_MASTER_KEY)).toBe(apiKey);
    expect(extractSecretLastFour(apiKey)).toBe('9kL2');
  });

  it('rejects tampered ciphertexts and malformed keys', () => {
    const encrypted = encryptSecret('AIzaSySecret1234', TEST_MASTER_KEY);
    const tampered = `${encrypted.slice(0, -2)}AA`;

    expect(() => decryptSecret(tampered, TEST_MASTER_KEY)).toThrow();
    expect(() => encryptSecret('secret', 'short-key')).toThrow();
    expect(() => encryptSecret('', TEST_MASTER_KEY)).toThrow();
  });
});

describe('HMAC-SHA256 verification', () => {
  it('verifies valid signatures and rejects tampered payloads or headers', () => {
    const body = Buffer.from('{"sessionId":"abc","status":"succeeded"}', 'utf8');
    const secret = 'webhook-secret-123';
    const signature = signHmacSha256(body, secret);

    expect(signature.startsWith('sha256=')).toBe(true);
    expect(verifyHmacSha256(body, signature, secret)).toBe(true);
    expect(verifyHmacSha256(Buffer.from('{"tampered":true}'), signature, secret)).toBe(false);
    expect(verifyHmacSha256(body, 'sha256=0000', secret)).toBe(false);
    expect(verifyHmacSha256(body, undefined, secret)).toBe(false);
  });
});

describe('JWT session tokens', () => {
  it('signs and verifies claims and rejects invalid secrets', async () => {
    const token = await signSessionToken(
      { userId: '550e8400-e29b-41d4-a716-446655440000', githubLogin: 'mateo', role: 'owner' },
      TEST_JWT_SECRET,
      '1h',
    );

    const claims = await verifySessionToken(token, TEST_JWT_SECRET);
    expect(claims).toEqual({
      userId: '550e8400-e29b-41d4-a716-446655440000',
      githubLogin: 'mateo',
      role: 'owner',
    });

    expect(await verifySessionToken(token, 'wrong-secret-key-that-is-32-chars-long')).toBeNull();
    expect(await verifySessionToken('not-a-jwt', TEST_JWT_SECRET)).toBeNull();
  });
});
