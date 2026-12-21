# DevPulse — Contexto Maestro del Proyecto

> **Lee este documento completo y [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md), [`docs/DESIGN.md`](docs/DESIGN.md), [`docs/STITCH_SCREENS.md`](docs/STITCH_SCREENS.md) y [`docs/ROADMAP_MVP.md`](docs/ROADMAP_MVP.md) antes de escribir código.**

---

## 1. Qué es DevPulse

**DevPulse** es una aplicación móvil nativa (**React Native + Expo**, TypeScript) que permite a desarrolladores dirigir sesiones persistentes de agentes de programación sobre sus repositorios de **GitHub** desde el celular — incluso cuando están fuera de casa sin acceso a su PC.

En lugar de mandar comandos aislados, cada tarea funciona como una **sesión conversacional con contexto persistente** (estilo *Antigravity* en el móvil) vinculada a una rama de trabajo dedicada. El usuario dicta por voz (transcripción *on-device*) o escribe instrucciones, itera sobre la misma rama viendo en el celular todo lo que cambió (*diff*, commits, estado de build/lint/tests, extractos de errores y comentarios de PR), y solo al terminar abre el **Pull Request** y hace **Merge**.

---

## 2. Reglas de producto cerradas (NO NEGOCIABLES)

1. **Idioma de la interfaz:** **Español** (`es`). Identificadores técnicos (repos, ramas, SHAs, archivos, mensajes de error de tests) se mantienen en su formato técnico/monoespaciado sin traducir.
2. **Conectividad:** La app asume conexión a internet (*always-online*). **No implementar modo offline ni cola local de sincronización** en v1.
3. **Transcripción de voz *on-device*:** La transcripción de voz a texto ocurre **en el dispositivo móvil**, nunca subiendo archivos de audio al backend. El texto transcrito siempre aparece en el campo editable para que el usuario lo revise o corrija antes de enviar.
4. **Creación de ramas desde la app:** El usuario puede elegir una rama existente o crear una **nueva rama** directamente desde la app (vía API de GitHub `POST /repos/{owner}/{repo}/git/refs`).
5. **Protección de ramas principales:** El agente **nunca** hace `push` directo a `main` / `master`. Siempre trabaja en una rama dedicada.
6. **PR solo al finalizar:** Durante las iteraciones el agente hace `commit` + `push` a la rama de trabajo **sin abrir ningún PR**. El Pull Request se crea **una sola vez** cuando el usuario pulsa explícitamente *«Crear PR»* al considerar terminado el trabajo.
7. **Conservación permanente de ramas:** **Las ramas de trabajo SIEMPRE se conservan en GitHub tras el merge.** Nunca borrar la rama automáticamente ni por defecto después de mergear.
8. **Revisión completa desde el móvil (antes y después del PR):**
   - Comparación directa `base...head` (`GET /repos/{owner}/{repo}/compare/{base}...{head}`) incluso antes de abrir el PR.
   - Resumen en lenguaje natural del agente + lista de archivos (`+ / -`) + visor de *diff* optimizado para pantalla de `390px`.
   - Estado de checks (`Build`, `Lint`, `Tests`) y **detalle legible de los errores de tests/logs**, con acción rápida *«Pedir al agente que lo arregle»*.
   - Comentarios del PR cuando el PR esté abierto.
9. **Multi-tenant desde el día 1 (preparado para escalar):**
   - v1 arranca restringida a la cuenta personal de GitHub del autor (`ALLOWED_GITHUB_LOGINS`), pero el esquema de base de datos, la autenticación (GitHub OAuth + JWT), la integración con **GitHub App** y las claves **BYOK** deben diseñarse aisladas por `userId` para que sus compañeros puedan usar DevPulse sin migrar arquitectura.
10. **Costo $0 en LLM para v1 + proveedor intercambiable:**
    - Proveedor por defecto: **Gemini API** vía `@google/genai` usando la **capa gratuita de Google AI Studio** (sin tarjeta de crédito).
    - **NO** intentar automatizar ni extraer cookies/sesiones de suscripciones de consumo (como Google AI Pro) para eludir la API oficial.
    - Diseñar la capa del runner con una **interfaz de proveedor intercambiable (BYOK multi-proveedor)** para soportar otros proveedores con *free tier* o claves propias de cada usuario.
    - Opcional útil: botón de *«Copiar prompt con contexto»* como respaldo manual si el usuario agota cuota gratuita diaria.

---

## 3. Stack técnico definido

| Capa | Tecnología | Notas |
| :--- | :--- | :--- |
| **App móvil** | **React Native + Expo** (TypeScript, Expo Router) | Android e iOS; voz *on-device* vía módulo nativo/dev build; Expo Push Notifications. |
| **Backend API** | **Node.js + TypeScript** (Fastify o Hono) | REST API tipada, GitHub OAuth + JWT, GitHub App client, HMAC-SHA256 webhooks, rate limiting. |
| **Base de datos** | **PostgreSQL** (Drizzle o Prisma ORM) | Multi-tenant (`User`, `GitHubInstallation`, `Repository`, `Session`, `Message`, `Run`, `CheckResult`). |
| **Contratos compartidos** | Paquete `packages/shared` (Zod + TypeScript) | Tipos, schemas de validación y estados compartidos entre `apps/mobile`, `apps/api` y `packages/runner`. |
| **Runner de agentes** | **GitHub Actions** (workflow reutilizable + `packages/runner` en Node/TS) | VM efímera limpia, `@google/genai`, lectura de `AGENTS.md`/`CLAUDE.md`, herramientas de archivos/shell, tests/lint, commit/push y callback firmado al backend. |

---

## 4. Estructura de monorepo objetivo

```text
DevPulse/
├── AGENTS.md                  # Puntero para agentes de IA
├── CLAUDE.md                  # Este documento (fuente de verdad)
├── README.md                  # Descripción general y guía rápida
├── docs/
│   ├── ARQUITECTURA.md        # Arquitectura técnica detallada, flujos, modelo de datos y API
│   ├── DESIGN.md              # Sistema de diseño oficial extraído de Stitch
│   ├── STITCH_SCREENS.md      # Inventario de las 6 pantallas diseñadas en Stitch
│   ├── ROADMAP_MVP.md         # Plan de implementación por fases
│   └── stitch/screens/        # Snapshots HTML de las 6 pantallas de Stitch
├── packages/
│   ├── shared/                # Tipos TS, enums de estado y esquemas Zod compartidos
│   └── runner/                # CLI/motor del agente ejecutado dentro de GitHub Actions
├── apps/
│   ├── api/                   # Backend Node.js + TypeScript + PostgreSQL
│   └── mobile/                # App React Native + Expo
└── .github/
    └── workflows/             # Workflow reutilizable de DevPulse + CI del propio monorepo
```

---

## 5. Diseño visual y referencia en Stitch

El concepto visual completo ya fue aprobado/generado en **Google Stitch**:
- **Stitch Project ID:** `18174896663918717720`
- **URL:** https://stitch.google.com/projects/18174896663918717720
- **Sistema de diseño local:** [`docs/DESIGN.md`](docs/DESIGN.md)
- **Detalle de pantallas y nodos:** [`docs/STITCH_SCREENS.md`](docs/STITCH_SCREENS.md)
- **Snapshots HTML locales:** `docs/stitch/screens/*.html`

Al implementar la UI en `apps/mobile`, respeta fielmente los tokens de color (`#95002A` / `#BE123C` primary, `#006398` secondary, superficies `#F9F9F9` / `#FFFFFF` / `#F3F3F3`, diff colors `#ECFDF5`/`#065F46` y `#FEF2F2`/`#991B1B`), la tipografía (**Plus Jakarta Sans**, **Inter**, **JetBrains Mono**) y los 6 flujos diseñados.

---

## 6. Convenciones de ingeniería

- **TypeScript estricto** (`"strict": true`) en todos los paquetes y apps; evitar `any`.
- **Seguridad:**
  - Nunca guardar tokens de GitHub ni API keys de LLM en la app móvil ni en commits.
  - Cifrar en reposo las claves BYOK en PostgreSQL (AES-256-GCM con clave maestra en entorno).
  - Validar todas las consultas con `userId` (aislamiento multi-tenant estricto).
  - Validar firmas **HMAC-SHA256** en todos los callbacks de GitHub Actions y webhooks de GitHub.
- **Git & Commits:**
  - Usar Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).
  - Mantener `.env` fuera del repositorio (`.env.example` siempre actualizado).
- **Calidad:**
  - Probar la lógica crítica (context builder, validación de ramas, HMAC, parser de diffs/errores, transiciones de estado de sesiones) con pruebas automatizadas.
  - Antes de pasar de una fase a la siguiente del [`docs/ROADMAP_MVP.md`](docs/ROADMAP_MVP.md), verificar typecheck, lint y tests.
