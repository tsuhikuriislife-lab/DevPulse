import { describe, expect, it } from 'vitest';
import {
  CreateSessionRequestSchema,
  MergePrRequestSchema,
  PRESERVE_BRANCH_AFTER_MERGE,
  RunnerCallbackPayloadSchema,
  RunnerContextPackageSchema,
  canTransitionSessionStatus,
  deriveSessionStatusAfterRun,
  isProtectedBranch,
  validateWorkBranchName,
} from '../src/index.js';

describe('branch-policy', () => {
  it('blocks main, master, and the repository default branch', () => {
    expect(isProtectedBranch('main')).toBe(true);
    expect(isProtectedBranch('MASTER')).toBe(true);
    expect(isProtectedBranch('develop', 'develop')).toBe(true);
    expect(isProtectedBranch('feat/filtro-fechas', 'main')).toBe(false);
    expect(PRESERVE_BRANCH_AFTER_MERGE).toBe(true);
  });

  it('validates legal work branch names and rejects unsafe git refs', () => {
    expect(validateWorkBranchName('feat/filtro-fechas', 'main')).toEqual({
      valid: true,
      normalized: 'feat/filtro-fechas',
    });

    expect(validateWorkBranchName('main', 'main').valid).toBe(false);
    expect(validateWorkBranchName('feat/with space', 'main').valid).toBe(false);
    expect(validateWorkBranchName('feat/..traversal', 'main').valid).toBe(false);
    expect(validateWorkBranchName('-leading-dash', 'main').valid).toBe(false);
    expect(validateWorkBranchName('branch.lock', 'main').valid).toBe(false);
  });
});

describe('session state machine', () => {
  it('enforces valid transitions and terminal states', () => {
    expect(canTransitionSessionStatus('active', 'running')).toBe(true);
    expect(canTransitionSessionStatus('running', 'ready_for_review')).toBe(true);
    expect(canTransitionSessionStatus('ready_for_review', 'pr_open')).toBe(true);
    expect(canTransitionSessionStatus('pr_open', 'merged')).toBe(true);
    expect(canTransitionSessionStatus('pr_open', 'running')).toBe(true);

    expect(canTransitionSessionStatus('merged', 'running')).toBe(false);
    expect(canTransitionSessionStatus('closed', 'pr_open')).toBe(false);
    expect(canTransitionSessionStatus('active', 'merged')).toBe(false);
  });

  it('derives session status from run result and checks', () => {
    expect(
      deriveSessionStatusAfterRun('succeeded', [{ status: 'passed' }, { status: 'passed' }], false),
    ).toBe('ready_for_review');

    expect(
      deriveSessionStatusAfterRun('succeeded', [{ status: 'passed' }, { status: 'failed' }], false),
    ).toBe('needs_fix');

    expect(deriveSessionStatusAfterRun('failed', [], true)).toBe('needs_fix');

    expect(deriveSessionStatusAfterRun('succeeded', [{ status: 'passed' }], true)).toBe('pr_open');
  });
});

describe('API and Runner Zod schemas', () => {
  const validUuid = '550e8400-e29b-41d4-a716-446655440000';

  it('rejects creating a session targeting a protected work branch', () => {
    const result = CreateSessionRequestSchema.safeParse({
      repositoryId: validUuid,
      baseBranch: 'main',
      workBranch: 'main',
      createBranch: false,
    });

    expect(result.success).toBe(false);
  });

  it('accepts valid CreateSessionRequest and MergePrRequest payloads', () => {
    const session = CreateSessionRequestSchema.parse({
      repositoryId: validUuid,
      baseBranch: 'main',
      workBranch: 'feat/filtro-fechas',
      initialPrompt: 'Agrega filtro por rango de fechas en reportes',
      inputMode: 'voice',
    });

    expect(session.createBranch).toBe(true);
    expect(session.inputMode).toBe('voice');

    const merge = MergePrRequestSchema.parse({});
    expect(merge.mergeMethod).toBe('squash');
    expect('deleteBranch' in merge).toBe(false);
  });

  it('validates runner context package and callback payloads', () => {
    const context = RunnerContextPackageSchema.parse({
      sessionId: validUuid,
      runId: validUuid,
      repositoryFullName: 'mateo/simap-api',
      baseBranch: 'main',
      workBranch: 'feat/filtro-fechas',
      objective: 'Añadir filtro por rango de fechas',
      recentMessages: [
        {
          role: 'user',
          content: 'Añadir filtro por rango de fechas',
          createdAt: '2026-12-21T22:00:00.000Z',
        },
      ],
    });
    expect(context.maxAgentSteps).toBe(15);
    expect(context.llmProvider).toBe('gemini');

    const callback = RunnerCallbackPayloadSchema.parse({
      sessionId: validUuid,
      runId: validUuid,
      status: 'succeeded',
      commitSha: 'a3f91c2',
      filesChangedCount: 3,
      additions: 48,
      deletions: 12,
      summary: 'Se añadió validación de fechas y pruebas unitarias.',
      checks: [
        { name: 'build', status: 'passed', errorExcerpt: null, logUrl: null },
        { name: 'test', status: 'passed', errorExcerpt: null, logUrl: null },
      ],
      finishedAt: '2026-12-21T22:05:00.000Z',
    });
    expect(callback.commitSha).toBe('a3f91c2');
  });
});
