import type { CheckStatus, RunStatus, SessionStatus } from './enums.js';

/**
 * Transiciones válidas de la máquina de estados de una sesión:
 * active → running → ready_for_review | needs_fix → pr_open → merged | closed
 * Permite iterar de nuevo hacia `running` desde `ready_for_review`, `needs_fix` y `pr_open`.
 */
export const ALLOWED_SESSION_TRANSITIONS: Readonly<
  Record<SessionStatus, readonly SessionStatus[]>
> = {
  active: ['running', 'closed'],
  running: ['ready_for_review', 'needs_fix', 'pr_open', 'closed'],
  ready_for_review: ['running', 'pr_open', 'closed'],
  needs_fix: ['running', 'pr_open', 'closed'],
  pr_open: ['running', 'merged', 'closed'],
  merged: [],
  closed: [],
};

export function canTransitionSessionStatus(from: SessionStatus, to: SessionStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_SESSION_TRANSITIONS[from].includes(to);
}

export function deriveSessionStatusAfterRun(
  runStatus: RunStatus,
  checks: ReadonlyArray<{ readonly status: CheckStatus }>,
  hasOpenPr: boolean,
): SessionStatus {
  if (runStatus === 'queued' || runStatus === 'running') {
    return 'running';
  }

  const hasFailedCheck = checks.some((check) => check.status === 'failed');
  if (runStatus === 'failed' || hasFailedCheck) {
    return 'needs_fix';
  }

  if (hasOpenPr) {
    return 'pr_open';
  }

  return 'ready_for_review';
}
