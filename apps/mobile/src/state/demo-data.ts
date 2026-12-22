import type {
  CheckStatus,
  DiffFile,
  InputMode,
  PrComment,
  ReasoningEffort,
  RunActivityEvent,
  SessionStatus,
} from '@devpulse/shared';

export interface DemoRepo {
  readonly id: string;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly branches: readonly string[];
  readonly workflowConfigured: boolean;
}

export interface DemoSessionCheck {
  readonly name: 'build' | 'lint' | 'test';
  readonly label: string;
  readonly status: CheckStatus;
  readonly errorTitle?: string;
  readonly errorExcerpt?: string;
}

export interface DemoChatTurn {
  readonly id: string;
  readonly kind: 'user' | 'agent_run';
  readonly inputMode?: InputMode;
  readonly content: string;
  readonly commitSha?: string;
  readonly additions?: number;
  readonly deletions?: number;
  readonly filesChangedCount?: number;
  readonly testSummary?: string;
  readonly testFailed?: boolean;
}

export interface DemoSession {
  readonly id: string;
  readonly repositoryFullName: string;
  readonly title: string;
  readonly baseBranch: string;
  readonly workBranch: string;
  readonly status: SessionStatus;
  readonly description: string;
  readonly commitsCount: number;
  readonly commitShas: readonly string[];
  readonly totalAdditions: number;
  readonly totalDeletions: number;
  readonly testsBadgeText: string;
  readonly testsFailed: boolean;
  readonly prNumber: number | null;
  readonly consolidatedSummary: string;
  readonly checks: readonly DemoSessionCheck[];
  readonly files: readonly DiffFile[];
  readonly turns: readonly DemoChatTurn[];
  readonly prComments: readonly PrComment[];
  readonly runningWorkflow?: string;
  readonly llmModel?: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly liveActivity?: readonly RunActivityEvent[];
}

export const INITIAL_REPOS: readonly DemoRepo[] = [
  {
    id: 'repo-simap-api',
    fullName: 'mateo/simap-api',
    defaultBranch: 'main',
    branches: ['main', 'develop'],
    workflowConfigured: true,
  },
  {
    id: 'repo-devpulse-app',
    fullName: 'mateo/devpulse-app',
    defaultBranch: 'main',
    branches: ['main', 'staging'],
    workflowConfigured: true,
  },
  {
    id: 'repo-portfolio',
    fullName: 'mateo/portfolio',
    defaultBranch: 'main',
    branches: ['main'],
    workflowConfigured: false,
  },
];

const REPORT_DIFF_FILES: readonly DiffFile[] = [
  {
    filename: 'src/validators/dateRange.ts',
    status: 'added',
    additions: 22,
    deletions: 0,
    hunks: [
      {
        header: '@@ -0,0 +1,11 @@',
        lines: [
          { type: 'addition', content: 'export function isValidRange(from?: string, to?: string): boolean {', oldLineNumber: null, newLineNumber: 1 },
          { type: 'addition', content: '  if (!from && !to) return true;', oldLineNumber: null, newLineNumber: 2 },
          { type: 'addition', content: '  if (!from || !to) return false;', oldLineNumber: null, newLineNumber: 3 },
          { type: 'addition', content: '  const start = Date.parse(from);', oldLineNumber: null, newLineNumber: 4 },
          { type: 'addition', content: '  const end = Date.parse(to);', oldLineNumber: null, newLineNumber: 5 },
          { type: 'addition', content: '  if (Number.isNaN(start) || Number.isNaN(end)) return false;', oldLineNumber: null, newLineNumber: 6 },
          { type: 'addition', content: '  return end >= start;', oldLineNumber: null, newLineNumber: 7 },
          { type: 'addition', content: '}', oldLineNumber: null, newLineNumber: 8 },
        ],
      },
    ],
  },
  {
    filename: 'src/routes/reports.ts',
    status: 'modified',
    additions: 38,
    deletions: 8,
    hunks: [
      {
        header: '@@ -18,6 +18,9 @@',
        lines: [
          { type: 'context', content: 'const { from, to } = req.query;', oldLineNumber: 18, newLineNumber: 18 },
          { type: 'deletion', content: 'return res.json(await listAll());', oldLineNumber: 19, newLineNumber: null },
          { type: 'addition', content: 'if (!isValidRange(from, to)) {', oldLineNumber: null, newLineNumber: 19 },
          { type: 'addition', content: '  return res.status(400).json({ err });', oldLineNumber: null, newLineNumber: 20 },
          { type: 'addition', content: '}', oldLineNumber: null, newLineNumber: 21 },
          { type: 'addition', content: 'return res.json(await listByDate(from, to));', oldLineNumber: null, newLineNumber: 22 },
        ],
      },
    ],
  },
  {
    filename: 'tests/ReportFilter.test.ts',
    status: 'modified',
    additions: 4,
    deletions: 4,
    hunks: [
      {
        header: '@@ -38,7 +38,8 @@',
        lines: [
          { type: 'context', content: "it('devuelve 400 cuando to < from', async () => {", oldLineNumber: 38, newLineNumber: 38 },
          { type: 'deletion', content: "  const res = await get('/reports?from=2026-12-10&to=2026-12-01');", oldLineNumber: 39, newLineNumber: null },
          { type: 'addition', content: "  const res = await get('/reports?from=2026-12-10T00:00:00Z&to=2026-12-01T00:00:00Z');", oldLineNumber: null, newLineNumber: 39 },
          { type: 'context', content: '  expect(res.status).toBe(400);', oldLineNumber: 42, newLineNumber: 42 },
          { type: 'context', content: '});', oldLineNumber: 43, newLineNumber: 43 },
        ],
      },
    ],
  },
];

export const INITIAL_SESSIONS: readonly DemoSession[] = [
  {
    id: 'filtro-fechas',
    repositoryFullName: 'mateo/simap-api',
    title: 'Filtro por rango de fechas',
    baseBranch: 'main',
    workBranch: 'feat/filtro-fechas',
    status: 'running',
    description: 'Filtro por rango de fechas ISO-8601 y validación 400 en reportes.',
    commitsCount: 2,
    commitShas: ['a3f91c2', 'b8e409d'],
    totalAdditions: 64,
    totalDeletions: 12,
    testsBadgeText: '1 test fallido',
    testsFailed: true,
    prNumber: null,
    consolidatedSummary:
      'Filtro por rango de fechas en formato ISO-8601 para el listado de reportes, con validación 400 cuando la fecha final es menor a la inicial.',
    runningWorkflow: 'devpulse-ci.yml',
    checks: [
      { name: 'build', label: 'Build OK', status: 'passed' },
      { name: 'lint', label: 'Lint OK', status: 'passed' },
      {
        name: 'test',
        label: 'Tests: 1 fallido',
        status: 'failed',
        errorTitle: 'Fallo en suite de integración',
        errorExcerpt: 'ReportFilter.test.ts:42 — Expected 400 but received 200',
      },
    ],
    files: REPORT_DIFF_FILES,
    turns: [
      {
        id: 't1',
        kind: 'user',
        inputMode: 'voice',
        content:
          'Agrega un filtro por rango de fechas en el listado de reportes y valida que la fecha final sea mayor a la inicial.',
      },
      {
        id: 't2',
        kind: 'agent_run',
        commitSha: 'a3f91c2',
        content:
          'Agregué los parámetros from y to en el controlador de reportes y el validador de rango en dateRange.ts.',
        additions: 64,
        deletions: 12,
        filesChangedCount: 3,
        testSummary: 'Tests: 1 fallido',
        testFailed: true,
      },
      {
        id: 't3',
        kind: 'user',
        inputMode: 'text',
        content: 'Corrige el test de fechas inválidas y usa el formato ISO.',
      },
    ],
    prComments: [
      {
        id: 'c1',
        authorLogin: 'elena',
        authorAvatarUrl: null,
        body: 'Probado con fechas límite en ISO-8601. La validación devuelve 400 como se esperaba. Listo para merge.',
        path: null,
        line: null,
        createdAt: '2026-12-21T22:48:00.000Z',
      },
    ],
  },
  {
    id: 'auth-biometric',
    repositoryFullName: 'mateo/simap-api',
    title: 'Refresh token biométrico',
    baseBranch: 'main',
    workBranch: 'feat/auth-biometric',
    status: 'needs_fix',
    description: 'Validación de refresh token biométrico en endpoints de sesión móvil.',
    commitsCount: 3,
    commitShas: ['91d20af', 'c44e12b', 'e7a109c'],
    totalAdditions: 82,
    totalDeletions: 19,
    testsBadgeText: '1 test fallido',
    testsFailed: true,
    prNumber: null,
    consolidatedSummary:
      'Añade verificación de firma biométrica y rotación atómica de refresh tokens para sesiones móviles.',
    checks: [
      { name: 'build', label: 'Build OK', status: 'passed' },
      { name: 'lint', label: 'Lint OK', status: 'passed' },
      {
        name: 'test',
        label: 'Tests: 1 fallido',
        status: 'failed',
        errorTitle: 'Fallo en suite de autenticación',
        errorExcerpt: 'BiometricRefresh.test.ts:67 — Expected token revocation on replay',
      },
    ],
    files: REPORT_DIFF_FILES,
    turns: [
      {
        id: 'b1',
        kind: 'user',
        inputMode: 'voice',
        content: 'Implementa rotación de refresh token biométrico con revocación al detectar reuso.',
      },
      {
        id: 'b2',
        kind: 'agent_run',
        commitSha: 'e7a109c',
        content: 'Se añadió la validación de firma y el middleware biométrico, pero queda 1 test de reuso por ajustar.',
        additions: 82,
        deletions: 19,
        filesChangedCount: 3,
        testSummary: 'Tests: 1 fallido',
        testFailed: true,
      },
    ],
    prComments: [],
  },
  {
    id: 'dark-mode',
    repositoryFullName: 'mateo/devpulse-app',
    title: 'Paleta adaptativa para visor de diffs',
    baseBranch: 'main',
    workBranch: 'feat/dark-mode',
    status: 'pr_open',
    description: 'Paleta de alto contraste y sintaxis adaptativa para el visor de diffs.',
    commitsCount: 5,
    commitShas: ['a3f91c2', 'b8e409d'],
    totalAdditions: 72,
    totalDeletions: 14,
    testsBadgeText: 'Tests OK',
    testsFailed: false,
    prNumber: 42,
    consolidatedSummary:
      'Paleta de alto contraste para bloques de diff en pantalla de 390px manteniendo legibilidad WCAG AA+.',
    checks: [
      { name: 'build', label: 'Build OK', status: 'passed' },
      { name: 'lint', label: 'Lint OK', status: 'passed' },
      { name: 'test', label: 'Tests: 24/24', status: 'passed' },
    ],
    files: REPORT_DIFF_FILES,
    turns: [
      {
        id: 'd1',
        kind: 'user',
        inputMode: 'text',
        content: 'Mejora el contraste de líneas añadidas y eliminadas en el visor de diff móvil.',
      },
      {
        id: 'd2',
        kind: 'agent_run',
        commitSha: 'b8e409d',
        content: 'Tokens actualizados y pruebas de contraste en verde (24/24). PR #42 listo para merge.',
        additions: 72,
        deletions: 14,
        filesChangedCount: 3,
        testSummary: 'Tests: 24/24',
        testFailed: false,
      },
    ],
    prComments: [
      {
        id: 'c2',
        authorLogin: 'elena',
        authorAvatarUrl: null,
        body: 'Probado con fechas límite en ISO-8601. La validación devuelve 400 como se esperaba. Listo para merge.',
        path: null,
        line: null,
        createdAt: '2026-12-21T22:48:00.000Z',
      },
    ],
  },
  {
    id: 'payment-timeout',
    repositoryFullName: 'mateo/simap-api',
    title: 'Idempotencia en webhook de cobros',
    baseBranch: 'main',
    workBranch: 'fix/payment-timeout',
    status: 'running',
    description: 'Reintento exponencial e idempotencia en webhook de cobros.',
    commitsCount: 2,
    commitShas: ['4f90ac1', '7c21be0'],
    totalAdditions: 41,
    totalDeletions: 9,
    testsBadgeText: 'Tests OK',
    testsFailed: false,
    prNumber: null,
    consolidatedSummary: 'Reintento exponencial e idempotencia con clave única por evento de pago.',
    runningWorkflow: 'devpulse-ci.yml',
    checks: [
      { name: 'build', label: 'Build OK', status: 'passed' },
      { name: 'lint', label: 'Lint OK', status: 'passed' },
      { name: 'test', label: 'Tests OK', status: 'passed' },
    ],
    files: REPORT_DIFF_FILES,
    turns: [
      {
        id: 'p1',
        kind: 'user',
        inputMode: 'voice',
        content: 'Añade backoff exponencial e idempotencia al webhook de cobros para evitar duplicados.',
      },
    ],
    prComments: [],
  },
  {
    id: 'case-studies',
    repositoryFullName: 'mateo/portfolio',
    title: 'Métricas y capturas en MDX',
    baseBranch: 'main',
    workBranch: 'feat/case-studies',
    status: 'ready_for_review',
    description: 'Generación estática de métricas y capturas en MDX.',
    commitsCount: 4,
    commitShas: ['19ba4f0', '33ce81a'],
    totalAdditions: 118,
    totalDeletions: 27,
    testsBadgeText: 'Tests OK',
    testsFailed: false,
    prNumber: null,
    consolidatedSummary: 'Generación estática de tarjetas de métricas y galerías en MDX.',
    checks: [
      { name: 'build', label: 'Build OK', status: 'passed' },
      { name: 'lint', label: 'Lint OK', status: 'passed' },
      { name: 'test', label: 'Tests: 18/18', status: 'passed' },
    ],
    files: REPORT_DIFF_FILES,
    turns: [
      {
        id: 'cs1',
        kind: 'user',
        inputMode: 'text',
        content: 'Genera estáticamente las métricas de rendimiento dentro de cada caso de estudio MDX.',
      },
      {
        id: 'cs2',
        kind: 'agent_run',
        commitSha: '33ce81a',
        content: 'Se añadió el loader MDX y los componentes de métricas. Build, lint y 18/18 tests en verde.',
        additions: 118,
        deletions: 27,
        filesChangedCount: 4,
        testSummary: 'Tests: 18/18',
        testFailed: false,
      },
    ],
    prComments: [],
  },
];
