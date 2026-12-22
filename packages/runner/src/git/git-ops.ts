import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { validateWorkBranchName } from '@devpulse/shared';

const execFileAsync = promisify(execFile);

export interface GitDiffStats {
  readonly filesChangedCount: number;
  readonly additions: number;
  readonly deletions: number;
}

export interface CommitAndPushOptions {
  readonly workspaceRoot: string;
  readonly baseBranch: string;
  readonly workBranch: string;
  readonly commitMessage: string;
  readonly push?: boolean;
  readonly authorName?: string;
  readonly authorEmail?: string;
}

export interface CommitAndPushResult {
  readonly committed: boolean;
  readonly pushed: boolean;
  readonly commitSha: string | null;
  readonly stats: GitDiffStats;
}

async function runGit(
  workspaceRoot: string,
  args: readonly string[],
): Promise<string> {
  const { stdout } = await execFileAsync('git', [...args], {
    cwd: workspaceRoot,
    maxBuffer: 2 * 1024 * 1024,
  });
  return stdout.trim();
}

export function parseGitNumstat(numstatOutput: string): GitDiffStats {
  if (numstatOutput.trim().length === 0) {
    return { filesChangedCount: 0, additions: 0, deletions: 0 };
  }

  let filesChangedCount = 0;
  let additions = 0;
  let deletions = 0;

  for (const line of numstatOutput.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const parts = trimmed.split('\t');
    filesChangedCount += 1;
    const addNum = Number.parseInt(parts[0] ?? '0', 10);
    const delNum = Number.parseInt(parts[1] ?? '0', 10);
    if (!Number.isNaN(addNum)) {
      additions += addNum;
    }
    if (!Number.isNaN(delNum)) {
      deletions += delNum;
    }
  }

  return { filesChangedCount, additions, deletions };
}

export async function ensureSafeWorkBranch(
  workspaceRoot: string,
  baseBranch: string,
  workBranch: string,
): Promise<string> {
  const check = validateWorkBranchName(workBranch, baseBranch);
  if (!check.valid) {
    throw new Error(check.reason);
  }

  const currentBranch = await runGit(workspaceRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const currentCheck = validateWorkBranchName(currentBranch, baseBranch);

  if (currentBranch !== check.normalized) {
    // Intenta hacer checkout de la rama local existente o crearla desde HEAD actual.
    try {
      await runGit(workspaceRoot, ['checkout', check.normalized]);
    } catch {
      await runGit(workspaceRoot, ['checkout', '-b', check.normalized]);
    }
  } else if (!currentCheck.valid) {
    throw new Error(currentCheck.reason);
  }

  const verifiedBranch = await runGit(workspaceRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const finalCheck = validateWorkBranchName(verifiedBranch, baseBranch);
  if (!finalCheck.valid || verifiedBranch !== check.normalized) {
    throw new Error(
      `Rama activa insegura ("${verifiedBranch}"). DevPulse nunca escribe en "${baseBranch}", main ni master.`,
    );
  }

  return verifiedBranch;
}

/**
 * Crea commit descriptivo sobre la rama de trabajo y hace push únicamente a `workBranch`.
 * Regla no negociable: jamás hace push a main/master y jamás abre un PR automáticamente.
 */
export async function commitAndPushWorkBranch(
  options: CommitAndPushOptions,
): Promise<CommitAndPushResult> {
  const branch = await ensureSafeWorkBranch(
    options.workspaceRoot,
    options.baseBranch,
    options.workBranch,
  );

  const statusOutput = await runGit(options.workspaceRoot, ['status', '--porcelain']);
  if (statusOutput.length === 0) {
    const headSha = await runGit(options.workspaceRoot, ['rev-parse', '--short=7', 'HEAD']).catch(
      () => null,
    );
    return {
      committed: false,
      pushed: false,
      commitSha: headSha,
      stats: { filesChangedCount: 0, additions: 0, deletions: 0 },
    };
  }

  await runGit(options.workspaceRoot, ['add', '-A']);
  const numstat = await runGit(options.workspaceRoot, ['diff', '--cached', '--numstat']);
  const stats = parseGitNumstat(numstat);

  const authorName = options.authorName ?? 'DevPulse Agent';
  const authorEmail = options.authorEmail ?? 'agent@devpulse.local';
  const message =
    options.commitMessage.trim().length > 0
      ? options.commitMessage.trim()
      : `chore(devpulse): iteración sobre ${branch}`;

  await runGit(options.workspaceRoot, [
    '-c',
    `user.name=${authorName}`,
    '-c',
    `user.email=${authorEmail}`,
    'commit',
    '-m',
    message,
  ]);

  const commitSha = await runGit(options.workspaceRoot, ['rev-parse', 'HEAD']);

  let pushed = false;
  if (options.push !== false) {
    await runGit(options.workspaceRoot, ['push', 'origin', `HEAD:refs/heads/${branch}`]);
    pushed = true;
  }

  return {
    committed: true,
    pushed,
    commitSha,
    stats,
  };
}
