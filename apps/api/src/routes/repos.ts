import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { HttpError } from '../errors/http-error.js';
import {
  createRequireAuth,
  getAuthenticatedUserId,
  requireUserWithGithubToken,
} from '../plugins/auth.js';
import type { DataStore } from '../repositories/types.js';
import type { GithubClient } from '../services/github-client.js';

export interface ReposRoutesDeps {
  readonly env: AppEnv;
  readonly store: DataStore;
  readonly githubClient: GithubClient;
}

const RepoIdParamsSchema = z.object({
  repoId: z.uuid(),
});

export async function registerReposRoutes(
  app: FastifyInstance,
  deps: ReposRoutesDeps,
): Promise<void> {
  const requireAuth = createRequireAuth(deps.env);

  app.get('/repos', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const repositories = await deps.store.listRepositories(userId);
    return { repositories };
  });

  app.post('/repos/sync', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const descriptors = await deps.githubClient.listRepositories(githubAccessToken);
    const repositories = await deps.store.syncRepositories(userId, descriptors);

    return {
      syncedCount: descriptors.length,
      repositories,
    };
  });

  app.get('/repos/:repoId/branches', { preHandler: [requireAuth] }, async (request) => {
    const userId = getAuthenticatedUserId(request);
    const { repoId } = RepoIdParamsSchema.parse(request.params);

    const repo = await deps.store.findRepositoryById(userId, repoId);
    if (!repo) {
      throw new HttpError(404, 'repository_not_found', 'Repositorio no encontrado.');
    }

    const { githubAccessToken } = await requireUserWithGithubToken(
      deps.store,
      userId,
      deps.env.byokEncryptionKey,
    );

    const branches = await deps.githubClient.listBranches(
      githubAccessToken,
      repo.owner,
      repo.name,
    );

    return {
      repositoryId: repo.id,
      defaultBranch: repo.defaultBranch,
      branches,
    };
  });
}
