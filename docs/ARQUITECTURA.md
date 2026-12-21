# DevPulse — Arquitectura Técnica (v1.2)

> **Estado:** Arquitectura aprobada y lista para implementación.  
> **Stack móvil:** React Native + Expo (TypeScript).  
> **Backend:** Node.js + TypeScript (Fastify/Hono) + PostgreSQL (multi-tenant desde el día 1).  
> **Agente LLM:** Gemini API vía `@google/genai` (capa gratuita de Google AI Studio en v1 + interfaz intercambiable BYOK multi-proveedor).  
> **Proveedor Git (v1):** GitHub personal (arquitectura basada en GitHub App lista para escalar a compañeros).  
> **Política de ramas:** Protección de `main`/`master` y **conservación permanente** de todas las ramas tras el merge.  
> **Conectividad:** Siempre online (sin cola offline en v1).  
> **Voz:** Transcripción *on-device* (sin envío de audio al servidor).

---

## 1. Visión general

**DevPulse** es un cliente móvil para dirigir sesiones persistentes de agentes de programación sobre repositorios de GitHub. Cada tarea vive en una **sesión con contexto** asociada a una **rama de trabajo dedicada**; el agente hace `commit` + `push` en cada iteración, el usuario revisa el *diff*, los commits y los errores de tests desde el celular, y solo cuando decide finalizar se abre el **Pull Request**.

```mermaid
flowchart LR
    subgraph Mobile["App Móvil (React Native + Expo)"]
        UI["UI Sesiones / Diff / Tests"]
        STT["Transcripción on-device"]
        Push["Notificaciones Push"]
    end

    subgraph Backend["Backend Ligero (Node/TS + PostgreSQL)"]
        API["REST API + GitHub OAuth / JWT"]
        DB["PostgreSQL (Multi-tenant por userId)"]
        GHClient["GitHub App Client"]
        Notifier["Servicio Push (Expo Push)"]
    end

    subgraph GitHub["GitHub"]
        GHAPI["GitHub REST API (Ramas / Compare / PR / Checks)"]
        Actions["GitHub Actions (Runner del Agente)"]
        LLM["LLM Provider (Gemini API free tier / BYOK)"]
    end

    STT --> UI
    UI <-->|"HTTPS (solo texto JSON)"| API
    API <--> DB
    API <--> GHClient
    GHClient <--> GHAPI
    GHClient -->|"workflow_dispatch"| Actions
    Actions <-->|"Inferencia + Tool calling"| LLM
    Actions -->|"commit + push a rama"| GHAPI
    Actions -->|"Callback HMAC (estado + resumen + logs)"| API
    API --> Notifier --> Push
```

---

## 2. Componentes y responsabilidades

### 2.1 App Móvil (`apps/mobile` — React Native + Expo)
- **Gestión de repos y ramas:** lista de repos autorizados, selector de rama base y creación de **nueva rama** (`feat/...`).
- **Entrada multimodal:** caja de texto + botón de dictado usando transcripción **local en el dispositivo**. El usuario siempre revisa y edita el texto antes de enviarlo.
- **Sesión tipo chat (contexto persistente):** muestra el hilo completo de instrucciones, respuestas/resúmenes del agente y cada ejecución (`Run`) realizada sobre la rama.
- **Revisión móvil:**
  - Vista de **archivos cambiados** (`+añadidas / -eliminadas`) usando la comparación `base...head` de GitHub (incluso antes de abrir el PR).
  - **Visor de *diff*** adaptado a pantalla de `390px` (colores semánticos, tipografía monoespaciada, legible sin zoom incómodo).
  - **Panel de Checks / Tests:** estado de build, lint y tests, más detalle legible de errores y logs con botón rápido *«Pedir al agente que lo arregle»*.
  - **Comentarios del PR** (una vez creado el PR).
- **Acciones:** *Iterar* (nueva instrucción sobre la misma rama), *Pedir arreglar fallo*, *Copiar prompt con contexto* (respaldo manual), *Crear PR* (al finalizar), *Aprobar y hacer Merge* (conservando la rama), *Descartar / Cerrar*.
- **Tiempo real y alertas:** polling inteligente / SSE mientras hay un `Run` activo y notificaciones push al terminar o fallar.

### 2.2 Backend Ligero (`apps/api` — Node.js + TypeScript + PostgreSQL)
> **Por qué existe un backend:** evita guardar tokens de GitHub o API keys en el móvil, persiste el historial de sesiones/contexto, recibe callbacks firmados desde GitHub Actions, envía notificaciones push y habilita **multi-tenancy** para escalar a más usuarios.

- **Stack:** **Node.js + TypeScript** (Fastify o Hono) + **PostgreSQL** (Supabase/Neon/Docker local) con ORM tipado (**Drizzle** o **Prisma**).
- **Responsabilidades:**
  - Autenticación con **GitHub OAuth + JWT** (v1: gateado con `ALLOWED_GITHUB_LOGINS`; v2: registro abierto a compañeros).
  - Integración mediante **GitHub App** (cada usuario instala la app únicamente en los repos que autorice).
  - Gestión cifrada de credenciales LLM (**BYOK** multi-proveedor, AES-256-GCM en reposo).
  - Persistencia de **sesiones, mensajes, ejecuciones y checks**, siempre filtrados por `userId`.
  - Ensamblado del **paquete de contexto** compacto enviado al runner en cada iteración.
  - Recepción del **webhook/callback** desde GitHub Actions validado con firma **HMAC-SHA256**.
  - Rate limiting por usuario y envío de **notificaciones push** vía Expo Push Service.

### 2.3 Runner del Agente (`packages/runner` + GitHub Actions)
- Un **workflow reutilizable central** (`agent-runner.yml`) que cada repositorio habilitado invoca desde `.github/workflows/devpulse.yml`.
- **Qué ocurre en cada ejecución (VM efímera aislada):**
  1. Hace `checkout` de la rama de trabajo de la sesión.
  2. Recibe el **paquete de contexto** de la sesión (objetivo, turnos recientes, `rollingSummary`, archivos modificados y últimos errores de tests).
  3. Lee las reglas del repo si existen (`AGENTS.md`, `CLAUDE.md`, `README.md`).
  4. Ejecuta el bucle agéntico llamando al proveedor LLM configurado (por defecto **Gemini Flash** vía `@google/genai` con capa gratuita de Google AI Studio) con herramientas acotadas de lectura/edición/búsqueda y comandos de verificación.
  5. Ejecuta **verificación** del repositorio (lint, build, tests).
  6. Si hay cambios válidos, hace `commit` con mensaje descriptivo y `push` a la **misma rama de trabajo** (**sin abrir PR**).
  7. Envía al backend un **callback HMAC** con:
     - Estado (`succeeded` / `failed`).
     - SHA del commit creado.
     - Resumen en español de qué cambió y por qué.
     - `rollingSummary` actualizado.
     - Resultado estructurado de los checks (`build`, `lint`, `test`) y extracto legible del error si algo falló.

> **Estrategia de coste $0 y proveedor intercambiable:**
> - El modelo **no** corre en GitHub Actions; la inferencia ocurre contra la API del proveedor.
> - En v1 se usa la **capa gratuita oficial de Gemini API (Google AI Studio)** sin necesidad de tarjeta de crédito.
> - Para maximizar la cuota diaria gratuita: modelo Flash por defecto, contexto comprimido (`rollingSummary`) y límite estricto de turnos por `Run` (ej. `MAX_AGENT_STEPS=15`).
> - La abstracción `LlmProvider` permite conectar otros proveedores con *free tier* o BYOK (p. ej. OpenRouter `:free`, Groq, Anthropic, OpenAI) sin tocar el resto del runner.

### 2.4 API de GitHub utilizada
- `GET /user/repos` / instalación GitHub App → listar repos disponibles.
- `GET /repos/{owner}/{repo}/branches` → listar ramas.
- `POST /repos/{owner}/{repo}/git/refs` → **crear nueva rama** desde el SHA de la rama base.
- `POST /repos/{owner}/{repo}/actions/workflows/{id}/dispatches` → disparar ejecución del agente.
- `GET /repos/{owner}/{repo}/compare/{base}...{head}` → obtener **archivos cambiados, commits y *diff* completo** antes y después del PR.
- `POST /repos/{owner}/{repo}/pulls` → crear el **Pull Request** una sola vez al pulsar *«Crear PR»*.
- `PUT /repos/{owner}/{repo}/pulls/{number}/merge` → hacer *merge* del PR (**nunca** llamar a `DELETE /git/refs/heads/{branch}`).
- `GET /repos/{owner}/{repo}/pulls/{number}/comments` & `issues/{number}/comments` → listar comentarios del PR.

---

## 3. Flujo de una sesión completa e iteraciones

```mermaid
sequenceDiagram
    actor U as Usuario (DevPulse)
    participant A as App React Native
    participant B as Backend (API + DB)
    participant G as GitHub API
    participant W as GitHub Actions (Runner)

    U->>A: Elige repo + rama base + "+ Crear nueva rama"
    A->>B: POST /sessions (repo, baseBranch, workBranch, createBranch=true)
    B->>G: POST /git/refs (refs/heads/workBranch)
    G-->>B: OK (rama creada)
    B-->>A: Sesión creada

    U->>A: Dicta (on-device) o escribe instrucción y revisa texto
    A->>B: POST /sessions/{id}/messages (content, inputMode)
    B->>B: Persiste mensaje + ensambla paquete de contexto
    B->>G: workflow_dispatch (runId, branch, contextToken/payload)
    W->>W: Lee contexto + edita código + corre build/lint/tests
    W->>G: commit + push a workBranch (SIN abrir PR)
    W->>B: POST /webhooks/github-actions (HMAC: estado, sha, resumen, checks)
    B-->>A: Expo Push Notification + estado actualizado

    U->>A: Revisa diff, commits y errores de tests
    A->>B: GET /sessions/{id}/diff
    B->>G: GET /compare/{base}...{head}
    G-->>B: Commits + archivos + patches
    B-->>A: Diff estructurado para móvil

    opt Iteración (ajustes o arreglo de tests)
        U->>A: Envía ajuste o pulsa "Pedir al agente que lo arregle"
        A->>B: POST /sessions/{id}/messages
        B->>G: workflow_dispatch (con historial + errores previos)
        W->>G: Nuevo commit + push a la misma rama
        W->>B: Callback actualizado
    end

    U->>A: Pulsa "Crear PR" (solo cuando termina)
    A->>B: POST /sessions/{id}/pr
    B->>G: POST /pulls (head: workBranch, base: baseBranch)
    G-->>B: PR creado (#42 + URL)
    B-->>A: Vista de PR (Aprobar y hacer Merge / Seguir iterando / Cerrar)

    U->>A: Pulsa "Aprobar y hacer Merge"
    A->>B: POST /sessions/{id}/pr/merge
    B->>G: PUT /pulls/{number}/merge (rama conservada)
    G-->>B: Merged
    B-->>A: Sesión marcada como merged
```

---

## 4. Estrategia de contexto persistente

Para replicar la experiencia de una sesión continua sin desperdiciar tokens:

1. **Memoria corta (siempre incluida):** objetivo inicial de la sesión + últimos *N* turnos (`user` / `agent`).
2. **Estado técnico actual (fuente de verdad):** rama base, rama de trabajo, último commit SHA, lista de archivos tocados (`compare`) y resultado del último check/error.
3. **Memoria comprimida (`rollingSummary`):** actualizado al final de cada `Run` con decisiones tomadas, intentos previos y restricciones del usuario.
4. **Inspección directa del repo:** el agente siempre lee el archivo actual en disco dentro de GitHub Actions antes de editarlo (nunca confía solo en el resumen).

---

## 5. Modelo de datos (PostgreSQL — Multi-tenant)

| Entidad | Campos principales | Propósito |
| :--- | :--- | :--- |
| **`users`** | `id`, `githubUserId`, `githubLogin`, `avatarUrl`, `role`, `llmProvider`, `encryptedLlmKey`, `expoPushToken`, `createdAt`, `updatedAt` | Aislamiento multi-tenant y preferencias por usuario. |
| **`github_installations`** | `id`, `userId`, `installationId`, `accountLogin`, `accountType`, `createdAt` | Instalaciones de la GitHub App por usuario. |
| **`repositories`** | `id`, `userId`, `installationId`, `githubRepoId`, `owner`, `name`, `defaultBranch`, `workflowConfigured`, `enabled`, `createdAt` | Repos conectados y estado de `.github/workflows/devpulse.yml`. |
| **`sessions`** | `id`, `userId`, `repositoryId`, `title`, `baseBranch`, `workBranch`, `status`, `prNumber`, `prUrl`, `rollingSummary`, `createdAt`, `updatedAt` | Hilo persistente de tarea vinculado a una rama y opcionalmente a un PR. |
| **`messages`** | `id`, `sessionId`, `role` (`user` \| `agent` \| `system`), `content`, `inputMode` (`text` \| `voice`), `createdAt` | Historial de conversación e iteraciones. |
| **`runs`** | `id`, `sessionId`, `messageId`, `ghRunId`, `status` (`queued` \| `running` \| `succeeded` \| `failed`), `commitSha`, `filesChangedCount`, `additions`, `deletions`, `summary`, `startedAt`, `finishedAt` | Cada ejecución individual del agente en GitHub Actions. |
| **`check_results`** | `id`, `runId`, `name` (`build` \| `lint` \| `test`), `status` (`passed` \| `failed` \| `skipped`), `errorExcerpt`, `logUrl`, `createdAt` | Resultado estructurado de validaciones y extractos de error legibles. |

**Máquina de estados de `sessions.status`:**  
`active` → `running` → `ready_for_review` | `needs_fix` → `pr_open` → `merged` | `closed`.

---

## 6. Superficie de API REST (`apps/api`)

| Método y ruta | Función |
| :--- | :--- |
| `POST /auth/github` | Intercambia código OAuth de GitHub por JWT de sesión (valida `ALLOWED_GITHUB_LOGINS` si está activo). |
| `GET /me` / `PATCH /me/settings` | Perfil, `expoPushToken`, proveedor LLM y guardado cifrado de clave BYOK. |
| `GET /repos` | Lista repos conectados del usuario y estado de configuración del workflow. |
| `POST /repos/sync` | Sincroniza repos desde GitHub / GitHub App. |
| `GET /repos/:repoId/branches` | Lista ramas del repo. |
| `GET /sessions` | Bandeja de sesiones filtrables por estado (`all`, `running`, `review`, `error`, `pr_open`) o repo. |
| `POST /sessions` | Crea sesión nueva y (si se solicita) crea la rama en GitHub + dispara el primer mensaje opcional. |
| `GET /sessions/:id` | Detalle completo: sesión, mensajes, `runs` y `check_results`. |
| `POST /sessions/:id/messages` | Añade nueva instrucción/iteración y dispara `workflow_dispatch`. |
| `GET /sessions/:id/diff` | Devuelve commits y archivos cambiados (`compare base...head`) formateados para el visor móvil. |
| `GET /sessions/:id/runs/:runId/logs` | Detalle de checks y extractos de error de esa ejecución. |
| `GET /sessions/:id/pr/comments` | Comentarios del PR cuando está abierto. |
| `POST /sessions/:id/pr` | Crea el Pull Request (una sola vez cuando el usuario finaliza). |
| `POST /sessions/:id/pr/merge` | Ejecuta el merge del PR **conservando siempre la rama**. |
| `POST /sessions/:id/close` | Cierra/descarta la sesión (y el PR si estuviera abierto). |
| `POST /webhooks/github-actions` | Callback HMAC-SHA256 desde el runner con estado, commit, resumen y checks. |
| `POST /webhooks/github` | Webhook oficial de GitHub (comentarios del PR, instalaciones de la app). |

---

## 7. Voz *on-device* en React Native

- **Regla:** cero subida de archivos de audio al backend; la transcripción ocurre en el teléfono.
- **Implementación recomendada en Expo:**
  - **Nivel 1 (MVP):** `expo-speech-recognition` (usa `SpeechRecognizer` en Android / `SFSpeechRecognizer` en iOS mediante Expo Dev Build; soporta español `es-ES`/`es-CO`/`es-419`).
  - **Nivel 2 (opcional futuro):** motor local empaquetado (`whisper.cpp` / ONNX) si se quiere independencia total del motor del SO.
- **Flujo UX:** pulsar *«Dictar»* → texto parcial en vivo en el campo de entrada → el usuario revisa/edita → pulsa enviar.

---

## 8. Seguridad y preparación para escalar

- **Aislamiento multi-tenant:** cada consulta SQL filtra explícitamente por `userId = req.user.id`.
- **Cero secretos en el móvil:** el cliente solo guarda el JWT de sesión en `expo-secure-store`.
- **Cifrado de claves BYOK:** las API keys de los usuarios se cifran en backend con AES-256-GCM y nunca se devuelven en texto plano al cliente (solo `configured: true` + últimos 4 caracteres).
- **Protección de `main` / `master`:** el backend rechaza crear o ejecutar sesiones cuya `workBranch` sea la rama por defecto o coincida con `main`/`master`.
- **Conservación de ramas:** el backend nunca invoca endpoints de borrado de ramas.
- **Seguridad del runner:** `workflow_dispatch` nunca recibe secretos en inputs públicos de logs; el runner solicita/recibe un token de ejecución de un solo uso o secretos efímeros, con timeout de 10–15 min y límite de pasos del agente.
