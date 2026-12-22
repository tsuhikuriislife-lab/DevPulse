import {
  CHECK_NAMES,
  CHECK_STATUSES,
  INPUT_MODES,
  LLM_PROVIDERS,
  MESSAGE_ROLES,
  RUN_STATUSES,
  SESSION_STATUSES,
  USER_ROLES,
} from '@devpulse/shared';
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', USER_ROLES);
export const llmProviderEnum = pgEnum('llm_provider', LLM_PROVIDERS);
export const sessionStatusEnum = pgEnum('session_status', SESSION_STATUSES);
export const messageRoleEnum = pgEnum('message_role', MESSAGE_ROLES);
export const inputModeEnum = pgEnum('input_mode', INPUT_MODES);
export const runStatusEnum = pgEnum('run_status', RUN_STATUSES);
export const checkNameEnum = pgEnum('check_name', CHECK_NAMES);
export const checkStatusEnum = pgEnum('check_status', CHECK_STATUSES);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    githubUserId: text('github_user_id').notNull(),
    githubLogin: text('github_login').notNull(),
    avatarUrl: text('avatar_url'),
    role: userRoleEnum('role').notNull().default('member'),
    llmProvider: llmProviderEnum('llm_provider').notNull().default('gemini'),
    encryptedLlmKey: text('encrypted_llm_key'),
    llmKeyLastFour: text('llm_key_last_four'),
    encryptedGithubToken: text('encrypted_github_token'),
    expoPushToken: text('expo_push_token'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_github_user_id_uidx').on(table.githubUserId),
    index('users_github_login_idx').on(table.githubLogin),
  ],
);

export const githubInstallations = pgTable(
  'github_installations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    installationId: text('installation_id').notNull(),
    accountLogin: text('account_login').notNull(),
    accountType: text('account_type').notNull().default('User'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('gh_installations_installation_id_uidx').on(table.installationId),
    index('gh_installations_user_id_idx').on(table.userId),
  ],
);

export const repositories = pgTable(
  'repositories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    installationId: uuid('installation_id').references(() => githubInstallations.id, {
      onDelete: 'set null',
    }),
    githubRepoId: text('github_repo_id').notNull(),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    defaultBranch: text('default_branch').notNull().default('main'),
    workflowConfigured: boolean('workflow_configured').notNull().default(false),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('repositories_user_github_repo_uidx').on(table.userId, table.githubRepoId),
    index('repositories_user_id_idx').on(table.userId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    baseBranch: text('base_branch').notNull(),
    workBranch: text('work_branch').notNull(),
    status: sessionStatusEnum('status').notNull().default('active'),
    prNumber: integer('pr_number'),
    prUrl: text('pr_url'),
    rollingSummary: text('rolling_summary'),
    llmModel: text('llm_model'),
    reasoningEffort: text('reasoning_effort'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_user_updated_idx').on(table.userId, table.updatedAt),
    index('sessions_user_status_idx').on(table.userId, table.status),
    index('sessions_repo_id_idx').on(table.repositoryId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    role: messageRoleEnum('role').notNull(),
    content: text('content').notNull(),
    inputMode: inputModeEnum('input_mode').notNull().default('text'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('messages_session_created_idx').on(table.sessionId, table.createdAt)],
);

export const runs = pgTable(
  'runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    ghRunId: text('gh_run_id'),
    status: runStatusEnum('status').notNull().default('queued'),
    commitSha: text('commit_sha'),
    filesChangedCount: integer('files_changed_count').notNull().default(0),
    additions: integer('additions').notNull().default(0),
    deletions: integer('deletions').notNull().default(0),
    summary: text('summary'),
    progressLog: text('progress_log'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('runs_session_started_idx').on(table.sessionId, table.startedAt)],
);

export const checkResults = pgTable(
  'check_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    name: checkNameEnum('name').notNull(),
    status: checkStatusEnum('status').notNull(),
    errorExcerpt: text('error_excerpt'),
    logUrl: text('log_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('check_results_run_id_idx').on(table.runId)],
);

export const schema = {
  users,
  githubInstallations,
  repositories,
  sessions,
  messages,
  runs,
  checkResults,
} as const;
