import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const PAYLOAD_VERSION = 'v1';

function parseMasterKey(hexKey: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error('La clave maestra AES-256-GCM debe tener exactamente 64 caracteres hexadecimales.');
  }
  return Buffer.from(hexKey, 'hex');
}

/**
 * Cifra un secreto (API key BYOK o token OAuth) en reposo usando AES-256-GCM.
 * Formato persistido: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`.
 */
export function encryptSecret(plaintext: string, masterKeyHex: string): string {
  if (plaintext.length === 0) {
    throw new Error('No se puede cifrar un secreto vacío.');
  }

  const key = parseMasterKey(masterKeyHex);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    PAYLOAD_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

export function decryptSecret(encodedPayload: string, masterKeyHex: string): string {
  const parts = encodedPayload.split(':');
  if (parts.length !== 4 || parts[0] !== PAYLOAD_VERSION) {
    throw new Error('Formato de secreto cifrado inválido.');
  }

  const [, ivB64, authTagB64, ciphertextB64] = parts;
  if (!ivB64 || !authTagB64 || !ciphertextB64) {
    throw new Error('Secreto cifrado incompleto.');
  }

  const key = parseMasterKey(masterKeyHex);
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Metadatos criptográficos inválidos en secreto cifrado.');
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function extractSecretLastFour(secret: string): string {
  const trimmed = secret.trim();
  return trimmed.slice(-4);
}
