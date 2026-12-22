import type {
  CheckResult,
  PrComment,
  Repository,
  Session,
  SessionDiffResponse,
} from '@devpulse/shared';
import type { ApiSessionDetailResponse } from '../services/api-client';
import type {
  DemoChatTurn,
  DemoRepo,
  DemoSession,
  DemoSessionCheck,
} from './demo-data';

export function mapApiRepoToUi(repo: Repository, branches?: readonly string[]): DemoRepo {
  return {
    id: repo.id,
    fullName: `${repo.owner}/${repo.name}`,
    defaultBranch: repo.defaultBranch,
    branches: branches && branches.length > 0 ? branches : [repo.defaultBranch],
    workflowConfigured: repo.workflowConfigured,
  };
}

function mapCheckToUi(check: CheckResult): DemoSessionCheck {
  const prefix = check.name === 'build' ? 'Build' : check.name === 'lint' ? 'Lint' : 'Tests';
  const label =
    check.status === 'passed'
      ? `${prefix} OK`
      : check.status === 'failed'
        ? `${prefix}: fallo`
        : `${prefix}: omitido`;

  return {
    name: check.name,
    label,
    status: check.status,
    errorTitle: check.status === 'failed' ? `Fallo en ${prefix}` : undefined,
    errorExcerpt: check.errorExcerpt ?? undefined,
  };
}

export function mapApiSessionSummaryToUi(
  session: Session,
  repos: readonly DemoRepo[],
  existing?: DemoSession,
): DemoSession {
  const repo = repos.find((r) => r.id === session.repositoryId);
  const repositoryFullName = repo?.fullName ?? existing?.repositoryFullName ?? 'repositorio';
  const testsFailed = session.status === 'needs_fix';

  return {
    id: session.id,
    repositoryFullName,
    title: session.title,
    baseBranch: session.baseBranch,
    workBranch: session.workBranch,
    status: session.status,
    description: session.rollingSummary ?? existing?.description ?? session.title,
    commitsCount: existing?.commitsCount ?? 0,
    commitShas: existing?.commitShas ?? [],
    totalAdditions: existing?.totalAdditions ?? 0,
    totalDeletions: existing?.totalDeletions ?? 0,
    testsBadgeText:
      existing?.testsBadgeText ?? (testsFailed ? 'Requiere arreglo' : 'Verificado'),
    testsFailed,
    prNumber: session.prNumber,
    consolidatedSummary:
      session.rollingSummary ?? existing?.consolidatedSummary ?? session.title,
    checks: existing?.checks ?? [],
    files: existing?.files ?? [],
    turns: existing?.turns ?? [],
    prComments: existing?.prComments ?? [],
    runningWorkflow: session.status === 'running' ? 'devpulse.yml' : undefined,
    llmModel: session.llmModel ?? existing?.llmModel,
    reasoningEffort: session.reasoningEffort ?? existing?.reasoningEffort,
    liveActivity: existing?.liveActivity ?? [],
  };
}

export function mapApiSessionDetailToUi(
  detail: ApiSessionDetailResponse,
  diff?: SessionDiffResponse,
  prComments?: readonly PrComment[],
): DemoSession {
  const latestRun = detail.runs.at(-1);
  const latestChecks = latestRun?.checks ?? [];
  const failedCount = latestChecks.filter((c) => c.status === 'failed').length;
  const commitShas = detail.runs
    .map((run) => run.commitSha)
    .filter((sha): sha is string => Boolean(sha))
    .map((sha) => sha.slice(0, 7));

  const turns: DemoChatTurn[] = [];
  const runByMessageId = new Map(
    detail.runs
      .filter((run) => run.messageId !== null)
      .map((run) => [run.messageId as string, run]),
  );

  for (const msg of detail.messages) {
    if (msg.role === 'user') {
      turns.push({
        id: msg.id,
        kind: 'user',
        inputMode: msg.inputMode,
        content: msg.content,
      });

      const linkedRun = runByMessageId.get(msg.id);
      if (linkedRun && linkedRun.summary) {
        const runFailed =
          linkedRun.status === 'failed' ||
          linkedRun.checks.some((check) => check.status === 'failed');
        turns.push({
          id: `run-${linkedRun.id}`,
          kind: 'agent_run',
          content: linkedRun.summary,
          commitSha: linkedRun.commitSha?.slice(0, 7),
          additions: linkedRun.additions,
          deletions: linkedRun.deletions,
          filesChangedCount: linkedRun.filesChangedCount,
          testSummary: runFailed ? 'Tests: con fallos' : 'Tests OK',
          testFailed: runFailed,
        });
      }
    } else if (msg.role === 'agent') {
      const alreadyRendered = turns.some(
        (turn) => turn.kind === 'agent_run' && turn.content === msg.content,
      );
      if (!alreadyRendered) {
        turns.push({
          id: msg.id,
          kind: 'agent_run',
          content: msg.content,
        });
      }
    }
  }

  return {
    id: detail.session.id,
    repositoryFullName: `${detail.repository.owner}/${detail.repository.name}`,
    title: detail.session.title,
    baseBranch: detail.session.baseBranch,
    workBranch: detail.session.workBranch,
    status: detail.session.status,
    description: detail.session.rollingSummary ?? detail.session.title,
    commitsCount: diff?.commits.length ?? commitShas.length,
    commitShas: diff
      ? diff.commits.map((c) => c.sha.slice(0, 7))
      : commitShas,
    totalAdditions: diff?.totalAdditions ?? latestRun?.additions ?? 0,
    totalDeletions: diff?.totalDeletions ?? latestRun?.deletions ?? 0,
    testsBadgeText:
      failedCount > 0
        ? `${failedCount} ${failedCount === 1 ? 'check fallido' : 'checks fallidos'}`
        : latestChecks.length > 0
          ? 'Tests OK'
          : detail.session.status === 'running'
            ? 'En ejecución'
            : 'Sin checks',
    testsFailed: failedCount > 0 || detail.session.status === 'needs_fix',
    prNumber: detail.session.prNumber,
    consolidatedSummary: detail.session.rollingSummary ?? detail.session.title,
    checks: latestChecks.map(mapCheckToUi),
    files: diff?.files ?? [],
    turns,
    prComments: prComments ?? [],
    runningWorkflow: detail.session.status === 'running' ? 'devpulse.yml' : undefined,
    llmModel: detail.session.llmModel ?? undefined,
    reasoningEffort: detail.session.reasoningEffort ?? undefined,
    liveActivity: latestRun?.progressLog ?? [],
  };
}
