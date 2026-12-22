import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE_PREFIX = 'sha256=';

export function signHmacSha256(payload: string | Buffer, secret: string): string {
  if (secret.length === 0) {
    throw new Error('El secreto HMAC-SHA256 no puede estar vacío.');
  }
  const digest = createHmac('sha256', secret).update(payload).digest('hex');
  return `${SIGNATURE_PREFIX}${digest}`;
}

export function verifyHmacSha256(
  payload: string | Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith(SIGNATURE_PREFIX) || secret.length === 0) {
    return false;
  }

  const expected = signHmacSha256(payload, secret);
  const actualBuf = Buffer.from(signatureHeader, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(actualBuf, expectedBuf);
}
