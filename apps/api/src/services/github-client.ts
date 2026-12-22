import {
  PRESERVE_BRANCH_AFTER_MERGE,
  validateWorkBranchName,
  type MergeMethod,
  type PrComment,
  type SessionDiffResponse,
} from '@devpulse/shared';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import { normalizeGithubFileStatus, parseUnifiedPatch } from './diff-parser.js';

export const DEVPULSE_WORKFLOW_FILENAME = 'devpulse.yml';
export const DEVPULSE_WORKFLOW_PATH = `.github/workflows/${DEVPULSE_WORKFLOW_FILENAME}`;

export interface GithubOAuthIdentity {
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly avatarUrl: string | null;
  readonly accessToken: string;
}

export interface GithubRepoDescriptor {
  readonly githubRepoId: string;
  readonly owner: string;
  readonly name: string;
  readonly defaultBranch: string;
  readonly workflowConfigured: boolean;
}

export interface GithubBranchDescriptor {
  readonly name: string;
  readonly sha: string;
  readonly protected: boolean;
}

export interface DispatchWorkflowInput {
  readonly owner: string;
  readonly repo: string;
  readonly workBranch: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly callbackUrl: string;
}

export interface CreatedPullRequest {
  readonly prNumber: number;
  readonly prUrl: string;
}

export interface MergedPullRequest {
  readonly merged: boolean;
  readonly sha: string | null;
  readonly branchPreserved: typeof PRESERVE_BRANCH_AFTER_MERGE;
}

/**
 * Contrato de cliente GitHub para DevPulse.
 * Por diseño NO existe ningún método de borrado de ramas: las ramas siempre se conservan tras el merge.
 */
export interface GithubClient {
  exchangeOAuthCode(code: string, redirectUri?: string): Promise<GithubOAuthIdentity>;
  listRepositories(accessToken: string, installationId?: string): Promise<GithubRepoDescriptor[]>;
  listBranches(
    accessToken: string,
    owner: string,
    repo: string,
    installationId?: string,
  ): Promise<GithubBranchDescriptor[]>;
  createBranch(
    accessToken: string,
    owner: string,
    repo: string,
    baseBranch: string,
    workBranch: string,
    defaultBranch?: string,
    installationId?: string,
  ): Promise<{ readonly ref: string; readonly sha: string }>;
  compareBranches(
    accessToken: string,
    owner: string,
    repo: string,
    baseBranch: string,
    workBranch: string,
    installationId?: string,
  ): Promise<SessionDiffResponse>;
  dispatchAgentWorkflow(
    accessToken: string,
    input: DispatchWorkflowInput,
    installationId?: string,
  ): Promise<void>;
  createPullRequest(
    accessToken: string,
    params: {
      readonly owner: string;
      readonly repo: string;
      readonly baseBranch: string;
      readonly workBranch: string;
      readonly title: string;
      readonly body: string;
    },
    installationId?: string,
  ): Promise<CreatedPullRequest>;
  listPullRequestComments(
    accessToken: string,
    owner: string,
    repo: string,
    prNumber: number,
    installationId?: string,
  ): Promise<PrComment[]>;
  mergePullRequest(
    accessToken: string,
    params: {
      readonly owner: string;
      readonly repo: string;
      readonly prNumber: number;
      readonly mergeMethod: MergeMethod;
      readonly commitTitle?: string;
    },
    installationId?: string,
  ): Promise<MergedPullRequest>;
  closePullRequest(
    accessToken: string,
    owner: string,
    repo: string,
    prNumber: number,
    installationId?: string,
  ): Promise<void>;
}

export interface OctokitGithubClientConfig {
  readonly oauthClientId: string;
  readonly oauthClientSecret: string;
  readonly appId?: string;
  readonly appPrivateKey?: string;
  readonly fetchFn?: typeof fetch;
}

export class OctokitGithubClient implements GithubClient {
  private readonly oauthClientId: string;
  private readonly oauthClientSecret: string;
  private readonly appId: string;
  private readonly appPrivateKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: OctokitGithubClientConfig) {
    this.oauthClientId = config.oauthClientId;
    this.oauthClientSecret = config.oauthClientSecret;
    this.appId = config.appId?.trim() ?? '';
    this.appPrivateKey = config.appPrivateKey?.trim() ?? '';
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async getOctokit(accessToken: string, installationId?: string): Promise<Octokit> {
    if (installationId && this.appId.length > 0 && this.appPrivateKey.length > 0) {
      const auth = createAppAuth({
        appId: this.appId,
        privateKey: this.appPrivateKey,
        installationId: Number.parseInt(installationId, 10),
      });
      const installationAuth = await auth({ type: 'installation' });
      return new Octokit({ auth: installationAuth.token });
    }

    if (accessToken.trim().length === 0) {
      throw new Error('No hay token de GitHub disponible para autenticar la solicitud.');
    }

    return new Octokit({ auth: accessToken });
  }

  async exchangeOAuthCode(code: string, redirectUri?: string): Promise<GithubOAuthIdentity> {
    if (!this.oauthClientId || !this.oauthClientSecret) {
      throw new Error(
        'Faltan GITHUB_OAUTH_CLIENT_ID o GITHUB_OAUTH_CLIENT_SECRET para intercambiar el código OAuth.',
      );
    }

    const tokenRes = await this.fetchFn('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: this.oauthClientId,
        client_secret: this.oauthClientSecret,
        code,
        ...(redirectUri ? { redirect_uri: redirectUri } : {}),
      }),
    });

    if (!tokenRes.ok) {
      throw new Error(`Error al intercambiar OAuth con GitHub (HTTP ${tokenRes.status}).`);
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenJson.access_token) {
      throw new Error(tokenJson.error_description ?? tokenJson.error ?? 'Token OAuth de GitHub ausente.');
    }

    const octokit = new Octokit({ auth: tokenJson.access_token });
    const { data: user } = await octokit.users.getAuthenticated();

    return {
      githubUserId: String(user.id),
      githubLogin: user.login,
      avatarUrl: user.avatar_url ?? null,
      accessToken: tokenJson.access_token,
    };
  }

  private async hasDevPulseWorkflow(octokit: Octokit, owner: string, repo: string): Promise<boolean> {
    try {
      await octokit.repos.getContent({
        owner,
        repo,
        path: DEVPULSE_WORKFLOW_PATH,
      });
      return true;
    } catch {
      return false;
    }
  }

  async listRepositories(accessToken: string, installationId?: string): Promise<GithubRepoDescriptor[]> {
    const octokit = await this.getOctokit(accessToken, installationId);
    const { data } = await octokit.repos.listForAuthenticatedUser({
      sort: 'updated',
      per_page: 50,
    });

    const descriptors = await Promise.all(
      data.map(async (repo): Promise<GithubRepoDescriptor> => {
        const owner = repo.owner.login;
        const workflowConfigured = await this.hasDevPulseWorkflow(octokit, owner, repo.name);
        return {
          githubRepoId: String(repo.id),
          owner,
          name: repo.name,
          defaultBranch: repo.default_branch ?? 'main',
          workflowConfigured,
        };
      }),
    );

    return descriptors;
  }

  async listBranches(
    accessToken: string,
    owner: string,
    repo: string,
    installationId?: string,
  ): Promise<GithubBranchDescriptor[]> {
    const octokit = await this.getOctokit(accessToken, installationId);
    const { data } = await octokit.repos.listBranches({
      owner,
      repo,
      per_page: 100,
    });

    return data.map((branch) => ({
      name: branch.name,
      sha: branch.commit.sha,
      protected: branch.protected,
    }));
  }

  async createBranch(
    accessToken: string,
    owner: string,
    repo: string,
    baseBranch: string,
    workBranch: string,
    defaultBranch?: string,
    installationId?: string,
  ): Promise<{ readonly ref: string; readonly sha: string }> {
    const check = validateWorkBranchName(workBranch, defaultBranch ?? baseBranch);
    if (!check.valid) {
      throw new Error(check.reason);
    }

    const octokit = await this.getOctokit(accessToken, installationId);
    const { data: baseRef } = await octokit.git.getRef({
      owner,
      repo,
      ref: `heads/${baseBranch}`,
    });

    const ref = `refs/heads/${check.normalized}`;
    try {
      await octokit.git.createRef({
        owner,
        repo,
        ref,
        sha: baseRef.object.sha,
      });
    } catch (error) {
      const status =
        typeof error === 'object' && error !== null && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : NaN;
      const message = error instanceof Error ? error.message : String(error);
      if (status === 422 || /reference already exists/i.test(message)) {
        throw new Error(`BRANCH_ALREADY_EXISTS:${check.normalized}`, { cause: error });
      }
      throw error;
    }

    return { ref, sha: baseRef.object.sha };
  }

  async compareBranches(
    accessToken: string,
    owner: string,
    repo: string,
    baseBranch: string,
    workBranch: string,
    installationId?: string,
  ): Promise<SessionDiffResponse> {
    const octokit = await this.getOctokit(accessToken, installationId);
    const { data } = await octokit.repos.compareCommitsWithBasehead({
      owner,
      repo,
      basehead: `${baseBranch}...${workBranch}`,
    });

    const files = (data.files ?? []).map((file) => ({
      filename: file.filename,
      previousFilename: file.previous_filename ?? null,
      status: normalizeGithubFileStatus(file.status),
      additions: file.additions,
      deletions: file.deletions,
      hunks: parseUnifiedPatch(file.patch),
    }));

    const commits = data.commits.map((commit) => ({
      sha: commit.sha,
      message: commit.commit.message,
      author: commit.author?.login ?? commit.commit.author?.name ?? 'unknown',
      authoredAt: commit.commit.author?.date ?? new Date().toISOString(),
    }));

    return {
      baseBranch,
      workBranch,
      aheadBy: data.ahead_by,
      behindBy: data.behind_by,
      totalAdditions: files.reduce((acc, file) => acc + file.additions, 0),
      totalDeletions: files.reduce((acc, file) => acc + file.deletions, 0),
      commits,
      files,
    };
  }

  async dispatchAgentWorkflow(
    accessToken: string,
    input: DispatchWorkflowInput,
    installationId?: string,
  ): Promise<void> {
    const branchCheck = validateWorkBranchName(input.workBranch);
    if (!branchCheck.valid) {
      throw new Error(branchCheck.reason);
    }

    const octokit = await this.getOctokit(accessToken, installationId);
    // Nunca enviar secretos ni claves BYOK como inputs visibles de workflow_dispatch.
    try {
      await octokit.actions.createWorkflowDispatch({
        owner: input.owner,
        repo: input.repo,
        workflow_id: DEVPULSE_WORKFLOW_FILENAME,
        ref: branchCheck.normalized,
        inputs: {
          session_id: input.sessionId,
          run_id: input.runId,
          callback_url: input.callbackUrl,
        },
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 404) {
        throw new Error(
          `WORKFLOW_NOT_FOUND:${input.owner}/${input.repo}`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  async createPullRequest(
    accessToken: string,
    params: {
      readonly owner: string;
      readonly repo: string;
      readonly baseBranch: string;
      readonly workBranch: string;
      readonly title: string;
      readonly body: string;
    },
    installationId?: string,
  ): Promise<CreatedPullRequest> {
    const branchCheck = validateWorkBranchName(params.workBranch, params.baseBranch);
    if (!branchCheck.valid) {
      throw new Error(branchCheck.reason);
    }

    const octokit = await this.getOctokit(accessToken, installationId);
    const { data } = await octokit.pulls.create({
      owner: params.owner,
      repo: params.repo,
      head: branchCheck.normalized,
      base: params.baseBranch,
      title: params.title,
      body: params.body,
    });

    return {
      prNumber: data.number,
      prUrl: data.html_url,
    };
  }

  async listPullRequestComments(
    accessToken: string,
    owner: string,
    repo: string,
    prNumber: number,
    installationId?: string,
  ): Promise<PrComment[]> {
    const octokit = await this.getOctokit(accessToken, installationId);
    const [issueComments, reviewComments] = await Promise.all([
      octokit.issues.listComments({ owner, repo, issue_number: prNumber, per_page: 100 }),
      octokit.pulls.listReviewComments({ owner, repo, pull_number: prNumber, per_page: 100 }),
    ]);

    const normalized: PrComment[] = [
      ...issueComments.data.map((comment) => ({
        id: `issue-${comment.id}`,
        authorLogin: comment.user?.login ?? 'unknown',
        authorAvatarUrl: comment.user?.avatar_url ?? null,
        body: comment.body ?? '',
        path: null,
        line: null,
        createdAt: comment.created_at,
      })),
      ...reviewComments.data.map((comment) => ({
        id: `review-${comment.id}`,
        authorLogin: comment.user?.login ?? 'unknown',
        authorAvatarUrl: comment.user?.avatar_url ?? null,
        body: comment.body,
        path: comment.path,
        line: comment.line ?? comment.original_line ?? null,
        createdAt: comment.created_at,
      })),
    ];

    return normalized.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }

  async mergePullRequest(
    accessToken: string,
    params: {
      readonly owner: string;
      readonly repo: string;
      readonly prNumber: number;
      readonly mergeMethod: MergeMethod;
      readonly commitTitle?: string;
    },
    installationId?: string,
  ): Promise<MergedPullRequest> {
    const octokit = await this.getOctokit(accessToken, installationId);
    const { data } = await octokit.pulls.merge({
      owner: params.owner,
      repo: params.repo,
      pull_number: params.prNumber,
      merge_method: params.mergeMethod,
      ...(params.commitTitle ? { commit_title: params.commitTitle } : {}),
    });

    // Regla no negociable: jamás eliminar la rama de trabajo tras el merge.
    return {
      merged: data.merged,
      sha: data.sha ?? null,
      branchPreserved: PRESERVE_BRANCH_AFTER_MERGE,
    };
  }

  async closePullRequest(
    accessToken: string,
    owner: string,
    repo: string,
    prNumber: number,
    installationId?: string,
  ): Promise<void> {
    const octokit = await this.getOctokit(accessToken, installationId);
    await octokit.pulls.update({
      owner,
      repo,
      pull_number: prNumber,
      state: 'closed',
    });
  }
}
