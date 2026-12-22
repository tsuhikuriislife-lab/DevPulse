import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_LLM_PROVIDER,
  PRESERVE_BRANCH_AFTER_MERGE,
  ReasoningEffortSchema,
  getDefaultEffortForModel,
  getDefaultModelForProvider,
  getLlmProviderOption,
  type InputMode,
  type LlmProviderName,
  type ReasoningEffort,
  type UserProfile,
} from '@devpulse/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DevPulseApiClient,
  type ApiHealthResponse,
} from '../services/api-client';
import {
  clearStoredJwt,
  loadStoredApiUrl,
  loadStoredJwt,
  loadStoredLlmEfforts,
  loadStoredLlmModel,
  saveStoredApiUrl,
  saveStoredJwt,
  saveStoredLlmEfforts,
  saveStoredLlmModel,
} from '../services/auth-storage';
import { getDefaultApiBaseUrl, getGithubOAuthClientId } from '../services/config';
import { startGithubOAuthFlow } from '../services/github-oauth';
import { registerForExpoPushToken } from '../services/push-notifications';
import {
  INITIAL_SESSIONS,
  type DemoRepo,
  type DemoSession,
} from './demo-data';
import {
  mapApiRepoToUi,
  mapApiSessionDetailToUi,
  mapApiSessionSummaryToUi,
} from './mappers';

const ACTIVE_POLLING_INTERVAL_MS = 4000;

export type ConnectionMode = 'signed_out' | 'api';

export interface CreateSessionInput {
  readonly repositoryFullName: string;
  readonly baseBranch: string;
  readonly workBranch: string;
  readonly createBranch?: boolean;
  readonly prompt: string;
  readonly inputMode: InputMode;
  readonly llmModel?: string;
  readonly reasoningEffort?: ReasoningEffort;
}

export interface DevPulsePreferences {
  readonly pushNotifications: boolean;
  readonly preserveBranchesAfterMerge: true;
  readonly onDeviceVoice: boolean;
  readonly llmProvider: LlmProviderName;
  readonly llmModel: string;
  readonly llmEffortsByModel: Readonly<Record<string, ReasoningEffort>>;
  readonly geminiKeyMasked: string;
  readonly llmKeyConfigured: boolean;
}

export interface DevPulseStoreValue {
  readonly mode: ConnectionMode;
  readonly isBootstrapping: boolean;
  readonly isRestoringSession: boolean;
  readonly isBusy: boolean;
  readonly apiBaseUrl: string;
  readonly userProfile: UserProfile | null;
  readonly repos: readonly DemoRepo[];
  readonly sessions: readonly DemoSession[];
  readonly preferences: DevPulsePreferences;
  getSession(id: string): DemoSession | undefined;
  updateApiBaseUrl(url: string): Promise<void>;
  checkApiHealth(overrideUrl?: string): Promise<ApiHealthResponse>;
  signInWithGithub(overrideUrl?: string): Promise<UserProfile>;
  signOutToDemo(): Promise<void>;
  refreshAll(): Promise<void>;
  syncRepositories(): Promise<void>;
  loadRepoBranches(repoFullName: string): Promise<readonly string[]>;
  refreshSessionDetail(sessionId: string): Promise<void>;
  loadSessionReviewData(sessionId: string): Promise<void>;
  loadPrComments(sessionId: string): Promise<void>;
  createSession(input: CreateSessionInput): Promise<DemoSession>;
  updateSessionLlmConfig(
    sessionId: string,
    config: { readonly llmModel: string; readonly reasoningEffort: ReasoningEffort },
  ): void;
  appendIteration(sessionId: string, content: string, inputMode: InputMode): Promise<void>;
  requestAgentFix(sessionId: string): Promise<void>;
  createPr(sessionId: string): Promise<number>;
  mergePr(sessionId: string): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
  togglePushNotifications(next: boolean): Promise<void>;
  toggleOnDeviceVoice(next: boolean): void;
  updateLlmProvider(provider: LlmProviderName): Promise<void>;
  updateLlmModel(modelId: string): Promise<void>;
  updateLlmEffort(modelId: string, effort: ReasoningEffort): Promise<void>;
  updateLlmKey(rawKey: string, provider?: LlmProviderName): Promise<void>;
  updateGeminiKey(rawKey: string): Promise<void>;
}

const DevPulseStoreContext = createContext<DevPulseStoreValue | null>(null);

export function DevPulseStoreProvider({ children }: { readonly children: ReactNode }) {
  const [mode, setMode] = useState<ConnectionMode>('signed_out');
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isRestoringSession, setIsRestoringSession] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => getDefaultApiBaseUrl());
  const [jwtToken, setJwtToken] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [repos, setRepos] = useState<readonly DemoRepo[]>([]);
  const [sessions, setSessions] = useState<readonly DemoSession[]>([]);
  const [preferences, setPreferences] = useState<DevPulsePreferences>({
    pushNotifications: true,
    preserveBranchesAfterMerge: PRESERVE_BRANCH_AFTER_MERGE,
    onDeviceVoice: true,
    llmProvider: DEFAULT_LLM_PROVIDER,
    llmModel: DEFAULT_GEMINI_MODEL,
    llmEffortsByModel: {},
    geminiKeyMasked: 'Sin configurar',
    llmKeyConfigured: false,
  });

  const tokenRef = useRef<string | null>(jwtToken);
  tokenRef.current = jwtToken;

  const apiClient = useMemo(
    () =>
      new DevPulseApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => tokenRef.current,
      }),
    [apiBaseUrl],
  );

  const syncProfileToPreferences = useCallback((profile: UserProfile) => {
    setUserProfile(profile);
    setPreferences((prev) => {
      const providerOption = getLlmProviderOption(profile.llmProvider);
      const validModel = providerOption.models.some((m) => m.id === prev.llmModel)
        ? prev.llmModel
        : providerOption.defaultModel;
      return {
        ...prev,
        pushNotifications: profile.expoPushEnabled,
        llmProvider: profile.llmProvider,
        llmModel: validModel,
        llmKeyConfigured: profile.llmKeyConfigured,
        geminiKeyMasked:
          profile.llmKeyConfigured && profile.llmKeyLastFour
            ? `••••••••••••${profile.llmKeyLastFour}`
            : 'Sin configurar',
      };
    });
  }, []);

  const hydrateFromApi = useCallback(
    async (client: DevPulseApiClient) => {
      const [{ user }, { repositories }, { sessions: apiSessions }] = await Promise.all([
        client.getMe(),
        client.listRepos(),
        client.listSessions('all'),
      ]);

      syncProfileToPreferences(user);
      const mappedRepos = repositories.map((repo) => mapApiRepoToUi(repo));
      setRepos(mappedRepos);
      setSessions((prev) => {
        const prevMap = new Map(prev.map((item) => [item.id, item]));
        return apiSessions.map((session) =>
          mapApiSessionSummaryToUi(session, mappedRepos, prevMap.get(session.id)),
        );
      });
    },
    [syncProfileToPreferences],
  );

  // Restaurar URL y JWT seguro al abrir la app
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [storedUrl, storedToken, storedModel, storedEffortsRaw] = await Promise.all([
          loadStoredApiUrl(),
          loadStoredJwt(),
          loadStoredLlmModel(),
          loadStoredLlmEfforts(),
        ]);

        const effectiveUrl = storedUrl ?? getDefaultApiBaseUrl();
        if (active && storedUrl) {
          setApiBaseUrl(storedUrl);
        }
        const validatedEfforts: Record<string, ReasoningEffort> = {};
        for (const [modelId, rawEffort] of Object.entries(storedEffortsRaw)) {
          const parsed = ReasoningEffortSchema.safeParse(rawEffort);
          if (parsed.success) {
            validatedEfforts[modelId] = parsed.data;
          }
        }
        if (active && (storedModel || Object.keys(validatedEfforts).length > 0)) {
          setPreferences((prev) => ({
            ...prev,
            ...(storedModel ? { llmModel: storedModel } : {}),
            ...(Object.keys(validatedEfforts).length > 0
              ? { llmEffortsByModel: validatedEfforts }
              : {}),
          }));
        }

        if (storedToken) {
          if (active) {
            setIsRestoringSession(true);
          }
          tokenRef.current = storedToken;
          if (active) {
            setJwtToken(storedToken);
          }
          const bootClient = new DevPulseApiClient({
            baseUrl: effectiveUrl,
            getToken: () => storedToken,
          });
          await hydrateFromApi(bootClient);
          if (active) {
            setMode('api');
          }
        }
      } catch {
        // Si el token expiró o el servidor no está accesible, limpia sesión y pide volver a iniciar sesión
        await clearStoredJwt();
        tokenRef.current = null;
        if (active) {
          setJwtToken(null);
          setUserProfile(null);
          setRepos([]);
          setSessions([]);
          setMode('signed_out');
        }
      } finally {
        if (active) {
          setIsRestoringSession(false);
          setIsBootstrapping(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [hydrateFromApi]);

  // Polling inteligente cada 4s mientras haya alguna sesión `running` en modo API real
  const hasRunningSession = useMemo(
    () => mode === 'api' && sessions.some((session) => session.status === 'running'),
    [mode, sessions],
  );

  useEffect(() => {
    if (!hasRunningSession) {
      return;
    }

    const intervalId = setInterval(() => {
      void apiClient
        .listSessions('all')
        .then(({ sessions: apiSessions }) => {
          setSessions((prev) => {
            const prevMap = new Map(prev.map((item) => [item.id, item]));
            return apiSessions.map((session) =>
              mapApiSessionSummaryToUi(session, repos, prevMap.get(session.id)),
            );
          });
        })
        .catch(() => undefined);
    }, ACTIVE_POLLING_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [apiClient, hasRunningSession, repos]);

  const getSession = useCallback(
    (id: string) => sessions.find((item) => item.id === id),
    [sessions],
  );

  const updateApiBaseUrl = useCallback(async (url: string) => {
    const clean = url.trim().replace(/\/$/, '');
    const target = clean.length > 0 ? clean : getDefaultApiBaseUrl();
    setApiBaseUrl(target);
    await saveStoredApiUrl(clean);
  }, []);

  const checkApiHealth = useCallback(
    async (overrideUrl?: string) => {
      const targetUrl = (overrideUrl ?? apiBaseUrl).trim().replace(/\/$/, '');
      const probeClient = new DevPulseApiClient({
        baseUrl: targetUrl,
        getToken: () => null,
      });
      return probeClient.health();
    },
    [apiBaseUrl],
  );

  const signInWithGithub = useCallback(async (overrideUrl?: string): Promise<UserProfile> => {
    setIsBusy(true);
    try {
      const targetUrl = (overrideUrl ?? apiBaseUrl).trim().replace(/\/$/, '');
      const clientForAuth = new DevPulseApiClient({
        baseUrl: targetUrl,
        getToken: () => tokenRef.current,
      });

      const clientId = getGithubOAuthClientId();
      const authRes = await startGithubOAuthFlow(clientId, targetUrl);
      if (!authRes) {
        throw new Error('Inicio de sesión con GitHub cancelado.');
      }

      setApiBaseUrl(targetUrl);
      await saveStoredApiUrl(targetUrl);
      await saveStoredJwt(authRes.token);
      tokenRef.current = authRes.token;
      setJwtToken(authRes.token);
      setMode('api');
      syncProfileToPreferences(authRes.user);

      // Sincroniza repositorios iniciales y registra Expo Push si está disponible
      const [syncRes, pushToken] = await Promise.all([
        clientForAuth.syncRepos().catch(() => null),
        registerForExpoPushToken().catch(() => null),
      ]);

      if (pushToken) {
        await clientForAuth.updateSettings({ expoPushToken: pushToken }).catch(() => undefined);
      }

      if (syncRes) {
        setRepos(syncRes.repositories.map((repo) => mapApiRepoToUi(repo)));
      }
      await hydrateFromApi(clientForAuth);
      return authRes.user;
    } finally {
      setIsBusy(false);
    }
  }, [apiBaseUrl, hydrateFromApi, syncProfileToPreferences]);

  const signOutToDemo = useCallback(async () => {
    await clearStoredJwt();
    tokenRef.current = null;
    setJwtToken(null);
    setUserProfile(null);
    setMode('signed_out');
    setRepos([]);
    setSessions([]);
    setPreferences({
      pushNotifications: true,
      preserveBranchesAfterMerge: PRESERVE_BRANCH_AFTER_MERGE,
      onDeviceVoice: true,
      llmProvider: DEFAULT_LLM_PROVIDER,
      llmModel: DEFAULT_GEMINI_MODEL,
      llmEffortsByModel: {},
      geminiKeyMasked: 'Sin configurar',
      llmKeyConfigured: false,
    });
  }, []);

  const refreshAll = useCallback(async () => {
    if (mode !== 'api') {
      return;
    }
    setIsBusy(true);
    try {
      await hydrateFromApi(apiClient);
    } finally {
      setIsBusy(false);
    }
  }, [apiClient, hydrateFromApi, mode]);

  const syncRepositories = useCallback(async () => {
    if (mode !== 'api') {
      return;
    }
    setIsBusy(true);
    try {
      const res = await apiClient.syncRepos();
      setRepos(res.repositories.map((repo) => mapApiRepoToUi(repo)));
    } finally {
      setIsBusy(false);
    }
  }, [apiClient, mode]);

  const loadRepoBranches = useCallback(
    async (repoFullName: string): Promise<readonly string[]> => {
      const repo = repos.find((r) => r.fullName === repoFullName);
      if (!repo) {
        return ['main'];
      }
      if (mode !== 'api') {
        return repo.branches;
      }

      const res = await apiClient.listBranches(repo.id);
      const branchNames = res.branches.map((b) => b.name);
      if (branchNames.length > 0) {
        setRepos((prev) =>
          prev.map((item) =>
            item.id === repo.id ? { ...item, branches: branchNames } : item,
          ),
        );
      }
      return branchNames.length > 0 ? branchNames : [repo.defaultBranch];
    },
    [apiClient, mode, repos],
  );

  const refreshSessionDetail = useCallback(
    async (sessionId: string) => {
      if (mode !== 'api') {
        return;
      }
      const detail = await apiClient.getSessionDetail(sessionId);
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === sessionId);
        const mapped = mapApiSessionDetailToUi(detail, undefined, existing?.prComments);
        const merged: DemoSession = {
          ...mapped,
          files: existing?.files ?? mapped.files,
          llmModel: existing?.llmModel ?? preferences.llmModel,
          reasoningEffort:
            existing?.reasoningEffort ??
            preferences.llmEffortsByModel[existing?.llmModel ?? preferences.llmModel] ??
            getDefaultEffortForModel(
              preferences.llmProvider,
              existing?.llmModel ?? preferences.llmModel,
            ),
        };
        return prev.some((s) => s.id === sessionId)
          ? prev.map((s) => (s.id === sessionId ? merged : s))
          : [merged, ...prev];
      });
    },
    [apiClient, mode, preferences.llmEffortsByModel, preferences.llmModel, preferences.llmProvider],
  );

  const loadSessionReviewData = useCallback(
    async (sessionId: string) => {
      if (mode !== 'api') {
        return;
      }
      const [detail, diff] = await Promise.all([
        apiClient.getSessionDetail(sessionId),
        apiClient.getSessionDiff(sessionId).catch(() => undefined),
      ]);
      const mapped = mapApiSessionDetailToUi(detail, diff);
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === sessionId);
        const merged: DemoSession = {
          ...mapped,
          llmModel: existing?.llmModel,
          reasoningEffort: existing?.reasoningEffort,
        };
        return prev.some((s) => s.id === sessionId)
          ? prev.map((s) => (s.id === sessionId ? merged : s))
          : [merged, ...prev];
      });
    },
    [apiClient, mode],
  );

  const loadPrComments = useCallback(
    async (sessionId: string) => {
      if (mode !== 'api') {
        return;
      }
      const [detail, commentsRes] = await Promise.all([
        apiClient.getSessionDetail(sessionId),
        apiClient.listPrComments(sessionId).catch(() => ({ comments: [] })),
      ]);
      const mapped = mapApiSessionDetailToUi(detail, undefined, commentsRes.comments);
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === sessionId);
        const merged: DemoSession = {
          ...mapped,
          llmModel: existing?.llmModel,
          reasoningEffort: existing?.reasoningEffort,
        };
        return prev.some((s) => s.id === sessionId)
          ? prev.map((s) => (s.id === sessionId ? merged : s))
          : [merged, ...prev];
      });
    },
    [apiClient, mode],
  );

  const createSession = useCallback(
    async (input: CreateSessionInput): Promise<DemoSession> => {
      const selectedModel = input.llmModel ?? preferences.llmModel;
      const selectedEffort =
        input.reasoningEffort ??
        preferences.llmEffortsByModel[selectedModel] ??
        getDefaultEffortForModel(preferences.llmProvider, selectedModel);

      if (mode === 'api') {
        const repo = repos.find((r) => r.fullName === input.repositoryFullName);
        if (!repo) {
          throw new Error(`Repositorio "${input.repositoryFullName}" no encontrado.`);
        }
        const created = await apiClient.createSession({
          repositoryId: repo.id,
          baseBranch: input.baseBranch,
          workBranch: input.workBranch,
          createBranch: input.createBranch ?? true,
          initialPrompt: input.prompt.trim(),
          inputMode: input.inputMode,
          llmModel: selectedModel,
          reasoningEffort: selectedEffort,
        });
        const detail = await apiClient.getSessionDetail(created.session.id);
        const mapped: DemoSession = {
          ...mapApiSessionDetailToUi(detail),
          llmModel: selectedModel,
          reasoningEffort: selectedEffort,
        };
        setSessions((prev) => [mapped, ...prev]);
        return mapped;
      }

      const id = `session-${Date.now()}`;
      const title =
        input.prompt.trim().slice(0, 44) + (input.prompt.trim().length > 44 ? '…' : '');
      const template = INITIAL_SESSIONS[0]!;
      const created: DemoSession = {
        ...template,
        id,
        repositoryFullName: input.repositoryFullName,
        title: title || input.workBranch,
        baseBranch: input.baseBranch,
        workBranch: input.workBranch,
        status: 'running',
        description: input.prompt.trim(),
        commitsCount: 1,
        commitShas: ['f2a9c10'],
        prNumber: null,
        runningWorkflow: 'devpulse-ci.yml',
        llmModel: selectedModel,
        reasoningEffort: selectedEffort,
        turns: [
          {
            id: `u-${Date.now()}`,
            kind: 'user',
            inputMode: input.inputMode,
            content: input.prompt.trim(),
          },
        ],
      };

      setSessions((prev) => [created, ...prev]);
      return created;
    },
    [apiClient, mode, preferences.llmEffortsByModel, preferences.llmModel, preferences.llmProvider, repos],
  );

  const updateSessionLlmConfig = useCallback(
    (
      sessionId: string,
      config: { readonly llmModel: string; readonly reasoningEffort: ReasoningEffort },
    ) => {
      setSessions((prev) =>
        prev.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                llmModel: config.llmModel,
                reasoningEffort: config.reasoningEffort,
              }
            : session,
        ),
      );
    },
    [],
  );

  const appendIteration = useCallback(
    async (sessionId: string, content: string, inputMode: InputMode) => {
      const trimmed = content.trim();
      if (trimmed.length === 0) {
        return;
      }

      if (mode === 'api') {
        const activeSession = sessions.find((s) => s.id === sessionId);
        const llmModel = activeSession?.llmModel ?? preferences.llmModel;
        const reasoningEffort =
          activeSession?.reasoningEffort ??
          preferences.llmEffortsByModel[llmModel] ??
          getDefaultEffortForModel(preferences.llmProvider, llmModel);
        await apiClient.sendMessage(sessionId, {
          content: trimmed,
          inputMode,
          llmModel,
          reasoningEffort,
        });
        await refreshSessionDetail(sessionId);
        return;
      }

      setSessions((prev) =>
        prev.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                status: 'running',
                runningWorkflow: 'devpulse-ci.yml',
                turns: [
                  ...session.turns,
                  {
                    id: `u-${Date.now()}`,
                    kind: 'user',
                    inputMode,
                    content: trimmed,
                  },
                ],
              }
            : session,
        ),
      );
    },
    [
      apiClient,
      mode,
      preferences.llmEffortsByModel,
      preferences.llmModel,
      preferences.llmProvider,
      refreshSessionDetail,
      sessions,
    ],
  );

  const requestAgentFix = useCallback(
    async (sessionId: string) => {
      const session = sessions.find((item) => item.id === sessionId);
      const failedCheck = session?.checks.find((c) => c.status === 'failed');
      const prompt = failedCheck?.errorExcerpt
        ? `Corrige el fallo detectado en tests: ${failedCheck.errorExcerpt}`
        : 'Corrige los tests fallidos y vuelve a verificar build y lint.';

      if (mode === 'api') {
        await appendIteration(sessionId, prompt, 'text');
        return;
      }

      setSessions((prev) =>
        prev.map((item) => {
          if (item.id !== sessionId) {
            return item;
          }
          return {
            ...item,
            status: 'ready_for_review',
            runningWorkflow: undefined,
            commitsCount: item.commitsCount + 1,
            commitShas: [...item.commitShas, 'b8e409d'],
            testsBadgeText: 'Tests: 24/24',
            testsFailed: false,
            checks: [
              { name: 'build', label: 'Build OK', status: 'passed' },
              { name: 'lint', label: 'Lint OK', status: 'passed' },
              { name: 'test', label: 'Tests: 24/24', status: 'passed' },
            ],
            turns: [
              ...item.turns,
              {
                id: `fix-u-${Date.now()}`,
                kind: 'user',
                inputMode: 'text',
                content: prompt,
              },
              {
                id: `fix-a-${Date.now() + 1}`,
                kind: 'agent_run',
                commitSha: 'b8e409d',
                content:
                  'Corregí la validación de fechas ISO-8601 y ahora los 24 tests pasan en verde.',
                additions: 8,
                deletions: 2,
                filesChangedCount: 2,
                testSummary: 'Tests: 24/24',
                testFailed: false,
              },
            ],
          };
        }),
      );
    },
    [appendIteration, mode, sessions],
  );

  const createPr = useCallback(
    async (sessionId: string): Promise<number> => {
      if (mode === 'api') {
        const res = await apiClient.createPr(sessionId, {});
        await refreshSessionDetail(sessionId);
        return res.prNumber;
      }

      const nextPrNumber = 42;
      setSessions((prev) =>
        prev.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                status: 'pr_open',
                prNumber: session.prNumber ?? nextPrNumber,
                runningWorkflow: undefined,
                testsBadgeText: 'Tests: 24/24',
                testsFailed: false,
                checks: [
                  { name: 'build', label: 'Build OK', status: 'passed' },
                  { name: 'lint', label: 'Lint OK', status: 'passed' },
                  { name: 'test', label: 'Tests: 24/24', status: 'passed' },
                ],
              }
            : session,
        ),
      );
      return nextPrNumber;
    },
    [
      apiClient,
      mode,
      preferences.llmEffortsByModel,
      preferences.llmModel,
      preferences.llmProvider,
      refreshSessionDetail,
      sessions,
    ],
  );

  const mergePr = useCallback(
    async (sessionId: string) => {
      if (mode === 'api') {
        await apiClient.mergePr(sessionId, { mergeMethod: 'squash' });
        await refreshSessionDetail(sessionId);
        return;
      }

      setSessions((prev) =>
        prev.map((session) =>
          session.id === sessionId
            ? { ...session, status: 'merged', runningWorkflow: undefined }
            : session,
        ),
      );
    },
    [
      apiClient,
      mode,
      preferences.llmEffortsByModel,
      preferences.llmModel,
      preferences.llmProvider,
      refreshSessionDetail,
      sessions,
    ],
  );

  const closeSession = useCallback(
    async (sessionId: string) => {
      if (mode === 'api') {
        await apiClient.closeSession(sessionId);
        await refreshSessionDetail(sessionId);
        return;
      }

      setSessions((prev) =>
        prev.map((session) =>
          session.id === sessionId
            ? { ...session, status: 'closed', runningWorkflow: undefined }
            : session,
        ),
      );
    },
    [
      apiClient,
      mode,
      preferences.llmEffortsByModel,
      preferences.llmModel,
      preferences.llmProvider,
      refreshSessionDetail,
      sessions,
    ],
  );

  const togglePushNotifications = useCallback(
    async (next: boolean) => {
      if (mode === 'api') {
        const token = next ? await registerForExpoPushToken() : null;
        const { user } = await apiClient.updateSettings({ expoPushToken: token });
        syncProfileToPreferences(user);
        return;
      }
      setPreferences((prev) => ({ ...prev, pushNotifications: next }));
    },
    [apiClient, mode, syncProfileToPreferences],
  );

  const toggleOnDeviceVoice = useCallback((next: boolean) => {
    setPreferences((prev) => ({ ...prev, onDeviceVoice: next }));
  }, []);

  const updateLlmProvider = useCallback(
    async (provider: LlmProviderName) => {
      const nextModel = getDefaultModelForProvider(provider);
      setPreferences((prev) => ({
        ...prev,
        llmProvider: provider,
        llmModel: nextModel,
      }));
      await saveStoredLlmModel(nextModel);

      if (mode === 'api') {
        const { user } = await apiClient.updateSettings({
          llmProvider: provider,
        });
        syncProfileToPreferences(user);
      }
    },
    [apiClient, mode, syncProfileToPreferences],
  );

  const updateLlmModel = useCallback(async (modelId: string) => {
    const trimmed = modelId.trim();
    if (trimmed.length === 0) {
      return;
    }
    setPreferences((prev) => ({ ...prev, llmModel: trimmed }));
    await saveStoredLlmModel(trimmed);
  }, []);

  const updateLlmEffort = useCallback(
    async (modelId: string, effort: ReasoningEffort) => {
      const trimmed = modelId.trim();
      if (trimmed.length === 0) {
        return;
      }
      const nextMap: Record<string, ReasoningEffort> = {
        ...preferences.llmEffortsByModel,
        [trimmed]: effort,
      };
      setPreferences((prev) => ({
        ...prev,
        llmEffortsByModel: {
          ...prev.llmEffortsByModel,
          [trimmed]: effort,
        },
      }));
      await saveStoredLlmEfforts(nextMap);
    },
    [preferences.llmEffortsByModel],
  );

  const updateLlmKey = useCallback(
    async (rawKey: string, provider?: LlmProviderName) => {
      const trimmed = rawKey.trim();
      if (trimmed.length < 8) {
        return;
      }

      const targetProvider = provider ?? preferences.llmProvider;
      if (mode === 'api') {
        const { user } = await apiClient.updateSettings({
          llmProvider: targetProvider,
          llmApiKey: trimmed,
        });
        syncProfileToPreferences(user);
        return;
      }

      const prefix = trimmed.slice(0, 6);
      const suffix = trimmed.slice(-4);
      setPreferences((prev) => ({
        ...prev,
        llmProvider: targetProvider,
        llmKeyConfigured: true,
        geminiKeyMasked: `${prefix}••••••${suffix}`,
      }));
    },
    [apiClient, mode, preferences.llmProvider, syncProfileToPreferences],
  );

  const updateGeminiKey = useCallback(
    async (rawKey: string) => {
      await updateLlmKey(rawKey, 'gemini');
    },
    [updateLlmKey],
  );

  const value = useMemo<DevPulseStoreValue>(
    () => ({
      mode,
      isBootstrapping,
      isRestoringSession,
      isBusy,
      apiBaseUrl,
      userProfile,
      repos,
      sessions,
      preferences,
      getSession,
      updateApiBaseUrl,
      checkApiHealth,
      signInWithGithub,
      signOutToDemo,
      refreshAll,
      syncRepositories,
      loadRepoBranches,
      refreshSessionDetail,
      loadSessionReviewData,
      loadPrComments,
      createSession,
      updateSessionLlmConfig,
      appendIteration,
      requestAgentFix,
      createPr,
      mergePr,
      closeSession,
      togglePushNotifications,
      toggleOnDeviceVoice,
      updateLlmProvider,
      updateLlmModel,
      updateLlmEffort,
      updateLlmKey,
      updateGeminiKey,
    }),
    [
      mode,
      isBootstrapping,
      isRestoringSession,
      isBusy,
      apiBaseUrl,
      userProfile,
      repos,
      sessions,
      preferences,
      getSession,
      updateApiBaseUrl,
      checkApiHealth,
      signInWithGithub,
      signOutToDemo,
      refreshAll,
      syncRepositories,
      loadRepoBranches,
      refreshSessionDetail,
      loadSessionReviewData,
      loadPrComments,
      createSession,
      updateSessionLlmConfig,
      appendIteration,
      requestAgentFix,
      createPr,
      mergePr,
      closeSession,
      togglePushNotifications,
      toggleOnDeviceVoice,
      updateLlmProvider,
      updateLlmModel,
      updateLlmEffort,
      updateLlmKey,
      updateGeminiKey,
    ],
  );

  return (
    <DevPulseStoreContext.Provider value={value}>{children}</DevPulseStoreContext.Provider>
  );
}

export function useDevPulseStore(): DevPulseStoreValue {
  const ctx = useContext(DevPulseStoreContext);
  if (!ctx) {
    throw new Error('useDevPulseStore debe usarse dentro de DevPulseStoreProvider.');
  }
  return ctx;
}
