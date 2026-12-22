# DevPulse — Documentación del Runner y GitHub Actions (Fase 2)

> **Alcance:** Fase 2 del [`ROADMAP_MVP.md`](ROADMAP_MVP.md) — Runner de Agentes (`packages/runner`) + Workflows de GitHub Actions (`.github/workflows`).  
> **Estado:** Implementado y verificado (`build`, `typecheck` y `35/35` tests en verde, incluida prueba E2E sobre un repositorio Git real con remoto bare).

---

## 1. Arquitectura del Runner (`packages/runner`)

El runner corre como proceso CLI aislado dentro de una VM efímera de **GitHub Actions** (o localmente para pruebas) y ejecuta el ciclo completo de una iteración de DevPulse sin abrir ningún Pull Request ni tocar `main`/`master`.

```text
packages/runner/src/
├── cli.ts                              # CLI (--context, --context-file, --fetch-context, --no-push, --dry-run)
├── engine/
│   └── agent-loop.ts                   # Bucle agéntico acotado (MAX_AGENT_STEPS + timeout + callback garantizado)
├── providers/
│   ├── types.ts                        # Interfaz intercambiable `LlmProvider`
│   ├── gemini-provider.ts              # Implementación por defecto con `@google/genai` (`gemini-4-hydrogen`)
│   ├── openai-compat-provider.ts       # Adaptador BYOK compatible Chat Completions (OpenRouter `:free`, Groq, OpenAI)
│   └── factory.ts                      # Resolución de proveedor desde configuración de sesión
├── tools/
│   ├── workspace-guard.ts              # Sandbox estricto de rutas (bloquea `..`, symlinks fuera del repo, `.git/` y `.env*`)
│   ├── repo-tools.ts                   # `list_files`, `search_text`, `read_file`, `write_file`, `replace_in_file`, `run_verification`
│   └── verifier.ts                     # Detección de scripts `build`/`lint`/`test`, ejecución con timeout y extractos legibles
├── prompt/
│   └── system-prompt.ts                # Carga automática de `AGENTS.md`/`CLAUDE.md`/`README.md` + inyección de contexto + parser JSON
├── git/
│   └── git-ops.ts                      # Flujo Git sin shell (`execFile`): valida rama segura, commit descriptivo y push solo a `workBranch`
└── callback/
    └── callback-client.ts              # Descarga de contexto y envío de resultado firmados con HMAC-SHA256
```

---

## 2. Flujo de seguridad sin secretos en inputs públicos

1. Cuando `apps/api` dispara `workflow_dispatch`, solo envía identificadores no sensibles (`session_id`, `run_id`, `callback_url`).
2. Dentro de GitHub Actions, el runner invoca `GET /webhooks/github-actions/context?sessionId=...&runId=...` en `apps/api` firmando `sessionId:runId:timestamp` con **HMAC-SHA256** (`x-devpulse-signature` + `x-devpulse-timestamp`, con ventana anti-replay de ±5 min).
3. El runner verifica que la rama activa no sea `main`, `master` ni `baseBranch` (doble guardia: primero en el paso shell del workflow y luego en `ensureSafeWorkBranch`).
4. Las herramientas de archivos bloquean cualquier path traversal, symlink fuera del workspace, acceso a `.git/` y lectura/escritura de archivos `.env*`.
5. Al terminar (incluso si ocurre una excepción), el runner envía `POST /webhooks/github-actions` firmado con HMAC-SHA256 para que la sesión nunca quede atascada en `running`.

---

## 3. Proveedores LLM (Costo $0 en v1 + BYOK multi-proveedor)

- **Por defecto (`gemini`):** `@google/genai` vía Interactions API (`store: false`, modelo por defecto `gemini-4-hydrogen`, configurable con `DEFAULT_LLM_MODEL` p. ej. `gemini-3.5-flash-lite` para maximizar la cuota gratuita de Google AI Studio).
- **BYOK alternativos ya operativos:** `openrouter` (incluye modelos `:free`), `groq` y `openai` mediante `OpenAiCompatibleProvider`.

---

## 4. Workflows de GitHub Actions incluidos

- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): CI del propio monorepo DevPulse (`build`, `typecheck`, `test`).
- [`.github/workflows/agent-runner.yml`](../.github/workflows/agent-runner.yml): workflow reutilizable (`workflow_call`) con `timeout-minutes: 15`, permisos mínimos `contents: write` (sin permiso de crear PRs), guardia de rama principal y ejecución segura pasando inputs vía `env:`.
- [`.github/workflows/templates/devpulse.yml`](../.github/workflows/templates/devpulse.yml): plantilla mínima lista para copiar en `.github/workflows/devpulse.yml` de cualquier repositorio objetivo.

### Cómo instalar DevPulse en un repositorio objetivo
1. Copia `.github/workflows/templates/devpulse.yml` en `.github/workflows/devpulse.yml` del repo objetivo y reemplaza `<OWNER>/DevPulse` por la ruta real de tu repo DevPulse en GitHub.
2. En el repo objetivo (**Settings → Secrets and variables → Actions**), añade:
   - `GEMINI_API_KEY` (clave gratuita de Google AI Studio)
   - `DEVPULSE_WEBHOOK_HMAC_SECRET` (el mismo secreto configurado en `WEBHOOK_HMAC_SECRET` de `apps/api`).

---

## 5. Prueba local del runner

Puedes ejecutar el runner localmente contra cualquier repo en modo validación (`--dry-run`) o contra una rama de trabajo real con `--no-push`:

```powershell
# Validar contexto JSON sin ejecutar cambios
node packages/runner/dist/cli.js --dry-run --context-file ./context.json

# Ejecutar localmente sin hacer push al remoto
$env:GEMINI_API_KEY="tu-clave-de-ai-studio"
node packages/runner/dist/cli.js --context-file ./context.json --repo-dir C:\ruta\a\tu-repo --no-push
```

### Verificación automatizada ejecutada
- `packages/runner/test/runner.test.ts` (**4 tests**): `GeminiProvider` (Interactions API), fábrica BYOK y parser de argumentos CLI.
- `packages/runner/test/tools-and-security.test.ts` (**4 tests**): sandbox de rutas (`.git`, `.env`, `..`), `OpenAiCompatibleProvider`, limpieza ANSI de extractos de error y parser JSON final.
- `packages/runner/test/e2e-local-repo.test.ts` (**1 test E2E real**): clona un remoto Git bare real, carga `AGENTS.md`, diagnostica y corrige un bug real en `src/dateRange.js`, ejecuta `npm test` (`node --test`) en verde, verifica que el commit llegó **únicamente** a `feat/filtro-fechas` dejando `main` intacta, y valida la firma HMAC-SHA256 exacta del callback.
- `apps/api/test/integration.test.ts`: actualizado para validar también `GET /webhooks/github-actions/context` con firma HMAC-SHA256.
