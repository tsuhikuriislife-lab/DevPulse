# DevPulse — Documentación de Implementación del Backend (Fase 1)

> **Alcance:** Fase 1 del [`ROADMAP_MVP.md`](ROADMAP_MVP.md) — Backend Multi-tenant y Contratos (`apps/api`).  
> **Estado:** Implementado y verificado (`build`, `typecheck` y `16/16` tests de `apps/api` en verde; `30/30` en todo el monorepo).

---

## 1. Qué cambió respecto a la Fase 0

En la Fase 0, `apps/api` contenía únicamente el esqueleto mínimo de Fastify (`GET /health`), la configuración base de Drizzle (`schema` vacío) y un cargador parcial de variables de entorno.

En la **Fase 1** se implementó toda la capa productiva del backend:

| Área | Fase 0 | Fase 1 (actual) |
| :--- | :--- | :--- |
| **Base de datos** | `schema.ts` vacío | 7 tablas PostgreSQL multi-tenant en Drizzle ORM + migración SQL generada (`apps/api/drizzle/0000_clumsy_tyrannus.sql`). |
| **Autenticación** | Sin auth | GitHub OAuth (`POST /auth/github`) + JWT HS256 (`jose`) + gate opcional `ALLOWED_GITHUB_LOGINS`. |
| **Secretos BYOK** | Sin cifrado | Cifrado autenticado **AES-256-GCM** con IV aleatorio por registro (`v1:<iv>:<tag>:<cipher>`) para claves LLM BYOK y tokens OAuth de GitHub. |
| **GitHub** | Sin cliente | `OctokitGithubClient` (`@octokit/rest` + `@octokit/auth-app`) con repos, ramas, creación segura de ramas, Compare `base...head`, `workflow_dispatch`, PR bajo demanda, comentarios, Merge y cierre. |
| **Ramas protegidas** | Solo en `packages/shared` | Doble guardia en Zod y en `POST /sessions` / `GithubClient.createBranch` que bloquea `main`, `master` y la `defaultBranch` real del repo. Sin ningún método de borrado de ramas. |
| **Diff & Contexto** | Pendiente | `parseUnifiedPatch` (hunks + números de línea para visor móvil de `390px`) y `buildRunnerContextPackage` (objetivo, últimos turnos, `rollingSummary` y checks fallidos). |
| **Webhooks & Push** | Pendiente | Callbacks HMAC-SHA256 verificados en tiempo constante sobre el raw body (`POST /webhooks/github-actions` y `POST /webhooks/github`) + envío a **Expo Push Service**. |
| **Protección API** | Solo CORS | `@fastify/rate-limit` por `userId` (o IP si anónimo) + manejo centralizado de `ZodError` y `HttpError`. |

---

## 2. Estructura de archivos de `apps/api`

```text
apps/api/
├── drizzle/
│   ├── 0000_clumsy_tyrannus.sql   # Migración SQL inicial de las 7 tablas e índices
│   └── meta/                      # Metadatos de snapshots de Drizzle Kit
├── src/
│   ├── app.ts                     # Factoría Fastify (CORS, rate-limit, errores, rutas)
│   ├── server.ts                  # Bootstrap de producción con PostgreSQL + DrizzleDataStore
│   ├── config/
│   │   └── env.ts                 # Validación Zod de secretos y configuración de entorno
│   ├── db/
│   │   ├── index.ts               # Pool `pg` + cliente Drizzle
│   │   └── schema.ts              # Esquema PostgreSQL (7 tablas + 8 enums + índices)
│   ├── errors/
│   │   └── http-error.ts          # Error HTTP tipado con código de dominio
│   ├── plugins/
│   │   └── auth.ts                # Middleware Bearer JWT y resolución segura de token GitHub
│   ├── repositories/
│   │   ├── types.ts               # Contrato `DataStore` multi-tenant + `toUserProfile`
│   │   ├── drizzle-store.ts       # Implementación PostgreSQL (consultas filtradas por `userId`)
│   │   └── in-memory-store.ts     # Implementación en memoria para tests de integración rápidos
│   ├── routes/
│   │   ├── auth.ts                # POST /auth/github, GET /me, PATCH /me/settings
│   │   ├── repos.ts               # GET /repos, POST /repos/sync, GET /repos/:repoId/branches
│   │   ├── sessions.ts            # Ciclo completo de sesiones, mensajes, diff, logs, PR y merge
│   │   └── webhooks.ts            # POST /webhooks/github-actions y POST /webhooks/github
│   ├── security/
│   │   ├── crypto.ts              # AES-256-GCM (encryptSecret, decryptSecret, lastFour)
│   │   ├── hmac.ts                # Firma y verificación HMAC-SHA256 con timingSafeEqual
│   │   └── jwt.ts                 # Firma y validación HS256 con `jose`
│   └── services/
│       ├── context-builder.ts     # Ensamblador de paquete de contexto compacto del runner
│       ├── diff-parser.ts         # Parser de unified diff a hunks estructurados para móvil
│       ├── expo-push.ts           # Validación de ExpoPushToken y envío vía Expo Push API
│       └── github-client.ts       # Cliente GitHub (Octokit + GitHub App + guardia de ramas)
└── test/
    ├── health.test.ts             # /health y validación de variables de entorno
    ├── security.test.ts           # AES-256-GCM, HMAC-SHA256 y JWT
    ├── services.test.ts           # Diff parser, context builder y Expo Push
    └── integration.test.ts        # Flujo HTTP completo, multi-tenant, bloqueos y webhooks
```

---

## 3. Modelo de datos PostgreSQL (Multi-tenant)

Definido en `apps/api/src/db/schema.ts` y materializado en `apps/api/drizzle/0000_clumsy_tyrannus.sql`:

1. **`users`**: `id`, `github_user_id` (único), `github_login`, `avatar_url`, `role` (`owner | member`), `llm_provider`, `encrypted_llm_key`, `llm_key_last_four`, `encrypted_github_token`, `expo_push_token`, `created_at`, `updated_at`.
2. **`github_installations`**: `id`, `user_id` (FK `users`), `installation_id` (único), `account_login`, `account_type`, `created_at`.
3. **`repositories`**: `id`, `user_id` (FK `users`), `installation_id` (FK opcional), `github_repo_id`, `owner`, `name`, `default_branch`, `workflow_configured`, `enabled`, `created_at`. Índice único `(user_id, github_repo_id)`.
4. **`sessions`**: `id`, `user_id` (FK `users`), `repository_id` (FK `repositories`), `title`, `base_branch`, `work_branch`, `status`, `pr_number`, `pr_url`, `rolling_summary`, `created_at`, `updated_at`. Índices en `(user_id, updated_at)` y `(user_id, status)`.
5. **`messages`**: `id`, `session_id` (FK `sessions`), `role` (`user | agent | system`), `content`, `input_mode` (`text | voice`), `created_at`.
6. **`runs`**: `id`, `session_id` (FK `sessions`), `message_id` (FK opcional), `gh_run_id`, `status` (`queued | running | succeeded | failed`), `commit_sha`, `files_changed_count`, `additions`, `deletions`, `summary`, `started_at`, `finished_at`.
7. **`check_results`**: `id`, `run_id` (FK `runs`), `name` (`build | lint | test`), `status` (`passed | failed | skipped`), `error_excerpt`, `log_url`, `created_at`.

### Aplicar migraciones en PostgreSQL local
Con Docker Desktop abierto, desde la raíz del monorepo:

```powershell
docker compose up -d postgres
npm.cmd --workspace=@devpulse/api run db:migrate
```

---

## 4. Superficie completa de API REST

| Método y ruta | Auth | Descripción |
| :--- | :--- | :--- |
| `GET /health` | Pública | Estado del servicio, proveedor/modelo por defecto y política `preserveBranchesPolicy: true`. |
| `POST /auth/github` | Pública | Intercambia `code` OAuth de GitHub, valida `ALLOWED_GITHUB_LOGINS`, cifra el token OAuth, hace upsert del usuario y devuelve `{ token, user }`. |
| `GET /me` | Bearer JWT | Devuelve el perfil del usuario sin exponer secretos (solo `llmKeyConfigured` y `llmKeyLastFour`). |
| `PATCH /me/settings` | Bearer JWT | Actualiza `expoPushToken`, `llmProvider` y cifra `llmApiKey` con AES-256-GCM (o la borra si es `null`). |
| `GET /repos` | Bearer JWT | Lista los repositorios pertenecientes al usuario autenticado. |
| `POST /repos/sync` | Bearer JWT | Sincroniza repositorios desde GitHub y detecta la presencia de `.github/workflows/devpulse.yml`. |
| `GET /repos/:repoId/branches` | Bearer JWT | Lista ramas del repositorio validando propiedad por `userId`. |
| `GET /sessions` | Bearer JWT | Lista sesiones filtrables por `filter` (`all`, `running`, `review`, `error`, `pr_open`) y `repositoryId`. |
| `POST /sessions` | Bearer JWT | Crea sesión, valida que `workBranch` no sea `main`/`master`/`defaultBranch`, crea la rama en GitHub si `createBranch: true`, y si recibe `initialPrompt` crea el primer `Run` y dispara `workflow_dispatch`. |
| `GET /sessions/:id` | Bearer JWT | Detalle completo de la sesión: metadatos, repositorio, mensajes, `runs` y `check_results`. |
| `POST /sessions/:id/messages` | Bearer JWT | Añade una nueva iteración, verifica transición válida hacia `running`, ensambla el paquete de contexto y dispara `workflow_dispatch`. |
| `GET /sessions/:id/diff` | Bearer JWT | Llama a GitHub Compare (`base...head`) y devuelve commits + archivos + hunks estructurados incluso antes de abrir PR. |
| `GET /sessions/:id/runs/:runId/logs` | Bearer JWT | Devuelve la ejecución y los `check_results` con sus extractos de error legibles. |
| `GET /sessions/:id/pr/comments` | Bearer JWT | Lista comentarios de conversación y de revisión de código del PR abierto ordenados cronológicamente. |
| `POST /sessions/:id/pr` | Bearer JWT | Abre el Pull Request bajo demanda una sola vez (`409` si ya existe PR o estado terminal). |
| `POST /sessions/:id/pr/merge` | Bearer JWT | Ejecuta `PUT /pulls/{number}/merge`, marca la sesión como `merged` y **conserva siempre la rama**. |
| `POST /sessions/:id/close` | Bearer JWT | Cierra la sesión (y el PR si estuviera abierto) sin eliminar la rama de trabajo. |
| `POST /webhooks/github-actions` | HMAC-SHA256 | Valida `x-devpulse-signature` sobre el raw body, persiste resultado del `Run`, checks, resumen y `rollingSummary`, actualiza `sessions.status` y envía Expo Push. |
| `POST /webhooks/github` | HMAC-SHA256 | Valida `x-hub-signature-256` sobre el raw body para eventos oficiales de GitHub (`ping`, `installation`, comentarios de PR). |

---

## 5. Garantías de seguridad implementadas

- **Aislamiento multi-tenant estricto:** todas las consultas en `DrizzleDataStore` y `InMemoryDataStore` filtran explícitamente por `userId = request.authUser.userId`. Cualquier intento de acceder a recursos de otro usuario devuelve `404` sin revelar su existencia.
- **Cero secretos en el cliente móvil:** `toUserProfile()` excluye `encryptedLlmKey` y `encryptedGithubToken`; el móvil solo recibe `llmKeyConfigured` y los últimos 4 caracteres (`llmKeyLastFour`).
- **Cifrado autenticado en reposo:** `encryptSecret` usa AES-256-GCM con IV aleatorio de 12 bytes y tag de autenticación de 16 bytes; cualquier manipulación del ciphertext falla en descifrado.
- **Validación HMAC en tiempo constante:** los webhooks usan un parser encapsulado en Fastify que conserva `request.rawBody` en `Buffer` y compara firmas con `crypto.timingSafeEqual`.
- **Protección de ramas y conservación permanente:** `validateWorkBranchName` bloquea `main`, `master` y `defaultBranch` antes de crear ramas o disparar workflows; `GithubClient` no expone ningún método de borrado de ramas.
- **Sin secretos en logs de GitHub Actions:** `dispatchAgentWorkflow` únicamente pasa `session_id`, `run_id` y `callback_url` como inputs públicos de `workflow_dispatch`.

---

## 6. Verificación automatizada

Suite ejecutada y en verde (`npm run build && npm run typecheck && npm run test`):

- `apps/api/test/security.test.ts` (**4 tests**): AES-256-GCM, detección de manipulación, HMAC-SHA256 y JWT.
- `apps/api/test/services.test.ts` (**4 tests**): `parseUnifiedPatch`, `buildRunnerContextPackage` y `HttpExpoPushService`.
- `apps/api/test/health.test.ts` (**3 tests**): `/health`, normalización de `ALLOWED_GITHUB_LOGINS` y validación de entorno.
- `apps/api/test/integration.test.ts` (**5 tests**): gate `ALLOWED_GITHUB_LOGINS`, cifrado BYOK en reposo, aislamiento multi-tenant entre `@mateo` y `@ana`, bloqueo de `main`/`defaultBranch`, ciclo completo sesión → callback HMAC fallido → Expo Push → diff pre-PR → iteración → callback verde → PR bajo demanda → comentarios → merge conservando rama → bloqueo de estados terminales.
