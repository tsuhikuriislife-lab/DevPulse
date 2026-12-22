/**
 * Reglas de dominio no negociables sobre ramas en DevPulse:
 * 1. Nunca se permite escribir o hacer push directo a `main`, `master` ni a la rama por defecto.
 * 2. Las ramas de trabajo SIEMPRE se conservan en GitHub tras el merge.
 */

export const PROTECTED_BRANCH_NAMES = ['main', 'master'] as const;

export const PRESERVE_BRANCH_AFTER_MERGE = true as const;

const INVALID_BRANCH_CHAR_PATTERN = /[\s~^:?*[\]\\@{}\x00-\x1f\x7f]/;

export interface ValidBranchResult {
  readonly valid: true;
  readonly normalized: string;
}

export interface InvalidBranchResult {
  readonly valid: false;
  readonly reason: string;
}

export type BranchValidationResult = ValidBranchResult | InvalidBranchResult;

export function isProtectedBranch(branchName: string, defaultBranch?: string): boolean {
  const normalized = branchName.trim().toLowerCase();
  if (normalized.length === 0) {
    return false;
  }

  if ((PROTECTED_BRANCH_NAMES as readonly string[]).includes(normalized)) {
    return true;
  }

  if (defaultBranch && normalized === defaultBranch.trim().toLowerCase()) {
    return true;
  }

  return false;
}

export function validateWorkBranchName(
  branchName: string,
  defaultBranch?: string,
): BranchValidationResult {
  const normalized = branchName.trim();

  if (normalized.length === 0) {
    return { valid: false, reason: 'El nombre de la rama no puede estar vacío.' };
  }

  if (normalized.length > 200) {
    return { valid: false, reason: 'El nombre de la rama excede el límite de 200 caracteres.' };
  }

  if (isProtectedBranch(normalized, defaultBranch)) {
    return {
      valid: false,
      reason: `La rama "${normalized}" está protegida. DevPulse requiere una rama de trabajo dedicada.`,
    };
  }

  if (
    normalized.startsWith('/') ||
    normalized.endsWith('/') ||
    normalized.startsWith('-') ||
    normalized.startsWith('.') ||
    normalized.endsWith('.') ||
    normalized.endsWith('.lock') ||
    normalized.includes('..') ||
    normalized.includes('//') ||
    INVALID_BRANCH_CHAR_PATTERN.test(normalized)
  ) {
    return {
      valid: false,
      reason: `El nombre de rama "${normalized}" no es una referencia Git válida.`,
    };
  }

  const segments = normalized.split('/');
  if (segments.some((segment) => segment.length === 0 || segment.startsWith('.') || segment.endsWith('.lock'))) {
    return {
      valid: false,
      reason: `El nombre de rama "${normalized}" contiene segmentos Git inválidos.`,
    };
  }

  return { valid: true, normalized };
}
