# DevPulse — Roadmap de Implementación (MVP)

Este plan define el orden recomendado para construir **DevPulse** de forma incremental, verificable y limpia.

---

## Fase 0 — Base del Monorepo y Herramientas
- Inicializar workspace (`pnpm` o `npm workspaces`) con TypeScript estricto compartido (`tsconfig.base.json`).
- Crear estructura base:
  - `packages/shared` (tipos de dominio, enums de estado de `Session`/`Run`/`CheckResult`, validadores Zod para API y callbacks).
  - `apps/api` (Fastify o Hono + Drizzle/Prisma + PostgreSQL + Vitest).
  - `packages/runner` (CLI del agente con proveedor intercambiable + `@google/genai`).
  - `apps/mobile` (Expo + Expo Router + TypeScript + tokens de `docs/DESIGN.md`).
- Añadir `docker-compose.yml` para PostgreSQL local y `.env.example` documentados.
- Verificación: `typecheck` y `test` en verde en todos los workspaces.

---

## Fase 1 — Backend Multi-tenant y Contratos (`apps/api`)
- Esquema PostgreSQL y migraciones (`users`, `github_installations`, `repositories`, `sessions`, `messages`, `runs`, `check_results`).
- Autenticación **GitHub OAuth + JWT** con gate opcional `ALLOWED_GITHUB_LOGINS` para pruebas privadas en v1.
- Cifrado **AES-256-GCM** para API keys BYOK en `users.encryptedLlmKey`.
- Cliente GitHub (`@octokit/rest` / GitHub App) con:
  - Listado de repos y ramas.
  - Creación de nueva rama (`POST /git/refs`) + guardia estricta que bloquea escritura directa a `main`/`master`.
  - Compare `base...head` parseado a formato amigable para móvil (archivos, stats y hunks de diff).
  - Creación de PR bajo demanda (`POST /sessions/:id/pr`), lectura de comentarios y Merge **sin borrar nunca la rama**.
- Endpoints de sesiones, mensajes, contexto persistente (`context-builder`) y callback firmado **HMAC-SHA256** (`POST /webhooks/github-actions`) + integración con **Expo Push**.
- Verificación: tests unitarios y de integración (auth, multi-tenant isolation por `userId`, bloqueo de `main`, HMAC, transiciones de estado).

---

## Fase 2 — Runner de Agentes y GitHub Actions (`packages/runner` + `.github/workflows`)
- Interfaz `LlmProvider` intercambiable + implementación por defecto `GeminiProvider` usando `@google/genai` (modelo Flash para optimizar capa gratuita de Google AI Studio).
- Herramientas seguras del agente dentro del workspace del repo: listar/buscar archivos, leer archivos, editar/escribir archivos, ejecutar verificación (lint/build/test) con timeout y límite de pasos (`MAX_AGENT_STEPS`).
- Lectura automática de `AGENTS.md` / `CLAUDE.md` del repositorio objetivo + inyección del contexto de la sesión (`rollingSummary`, últimos mensajes, errores recientes).
- Flujo Git seguro: commit descriptivo + `push` a `workBranch` (nunca `main`, nunca abre PR).
- Generación de resumen estructurado + extractos legibles de fallos de test y envío de callback firmado HMAC al backend.
- Workflow reutilizable `.github/workflows/agent-runner.yml` + plantilla mínima `devpulse.yml` para instalar en repos objetivo.
- Verificación: pruebas locales del runner en un repo de prueba + prueba real con `workflow_dispatch`.

---

## Fase 3 — App Móvil (`apps/mobile` — React Native + Expo)
- Sistema de diseño fiel a [`docs/DESIGN.md`](DESIGN.md) (tokens de color, fuentes **Plus Jakarta Sans**, **Inter** y **JetBrains Mono**, componentes base: `Card`, `Badge`, `Button`, `Chip`, `DiffViewer`).
- Navegación (`Expo Router`) e implementación de las **6 pantallas** de [`docs/STITCH_SCREENS.md`](STITCH_SCREENS.md):
  1. `Sesiones` (filtros, tarjetas, estado en vivo, FAB `+ Nueva sesión`).
  2. `Nueva sesión` (repo, rama base, `+ Crear nueva rama`, dictado *on-device* editable).
  3. `Sesión · contexto` (hilo conversacional persistente, tarjetas de `Run`, barra de iteración por voz/texto, botón `Copiar prompt con contexto`).
  4. `Revisar cambios` (pestañas `Resumen` / `Archivos` / `Tests & Logs`, errores legibles con botón *«Pedir al agente que lo arregle»*, visor de *diff* móvil y dock `Iterar` / `Crear PR` / `Descartar`).
  5. `Detalle PR` (checks, resumen, comentarios, aviso de conservación de rama, `Aprobar y hacer Merge`).
  6. `Repos y Ajustes` (cuenta GitHub, estado de workflow por repo, configuración Gemini API BYOK y notificaciones push).
- Integración de reconocimiento de voz **on-device** (`expo-speech-recognition`) y **Expo Push Notifications**.

---

## Fase 4 — End-to-End, Pulido y Escalado a Compañeros
- Prueba E2E completa en un repositorio real: crear rama → dictar tarea → revisar diff y error de test → iterar para arreglarlo → abrir PR → aprobar y hacer Merge → verificar que la rama sigue intacta en GitHub.
- Guía de despliegue (Railway/Render/Fly.io + Neon/Supabase + Expo EAS build).
- Flujo de onboarding de compañeros: quitar restricción de `ALLOWED_GITHUB_LOGINS`, instalar GitHub App en sus repos y configurar su propia clave BYOK.
