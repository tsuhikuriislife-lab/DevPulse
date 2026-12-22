# DevPulse — Guía de Conexión Real y Prueba End-to-End (Fases 3 y 4)

Esta guía resume los pasos exactos para pasar del **modo demo** al flujo real de punta a punta: crear una rama desde el celular, ejecutar el agente con Gemini en GitHub Actions, revisar el diff y errores de tests en tu teléfono, iterar, abrir el PR y hacer Merge conservando la rama.

---

## Paso 1 — Levantar PostgreSQL local y aplicar migraciones

1. Abre **Docker Desktop**.
2. En `c:\Users\mateo\.gemini\antigravity\scratch\DevPulse`:
   ```powershell
   docker compose up -d postgres
   npm.cmd --workspace=@devpulse/api run db:migrate
   ```

---

## Paso 2 — Configurar `.env` (raíz) y `apps/mobile/.env`

1. Copia `.env.example` a `.env` en la raíz del monorepo y genera secretos reales:
   ```powershell
   node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log('BYOK_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log('WEBHOOK_HMAC_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Crea una **GitHub OAuth App** en GitHub → *Settings → Developer settings → OAuth Apps → New OAuth App*:
   - **Authorization callback URL:** `devpulse://auth/callback` (o la URL que imprime Expo Linking en Expo Go; en Expo Go puedes usar `exp://<TU_IP_LAN>:8081/--/auth/callback` o un Dev Build con `devpulse://auth/callback`).
   - Copia `Client ID` y `Client Secret` a `GITHUB_OAUTH_CLIENT_ID` y `GITHUB_OAUTH_CLIENT_SECRET` en `.env`.
3. Define `ALLOWED_GITHUB_LOGINS=tu_usuario_github` para mantener v1 privada.
4. Obtén tu clave gratuita de **Gemini API** en Google AI Studio (sin tarjeta de crédito) y guárdala para el Paso 4.
5. En `apps/mobile/.env` (solo variables públicas `EXPO_PUBLIC_*`, **nunca secretos**):
   ```env
   EXPO_PUBLIC_API_URL=http://<TU_IP_LAN>:3000
   EXPO_PUBLIC_GITHUB_CLIENT_ID=<TU_GITHUB_OAUTH_CLIENT_ID>
   ```

---

## Paso 3 — Exponer `apps/api` para recibir callbacks de GitHub Actions

GitHub Actions corre en la nube y necesita una URL HTTPS pública para llamar a:
- `GET /webhooks/github-actions/context`
- `POST /webhooks/github-actions`

Tienes dos opciones:
- **Rápida para pruebas locales:** abre un túnel apuntando a `localhost:3000` (por ejemplo `cloudflared tunnel --url http://localhost:3000`) y coloca esa URL HTTPS en `API_PUBLIC_URL` dentro de `.env` (y en `EXPO_PUBLIC_API_URL` o directamente en la pantalla **Conexión** dentro de la app móvil).
- **Despliegue permanente:** sube `apps/api` a **Railway / Render / Fly.io** conectado a PostgreSQL (**Neon / Supabase**).

---

## Paso 4 — Habilitar un repositorio objetivo en GitHub

1. Sube este repositorio **DevPulse** a GitHub (por ejemplo `mateo/DevPulse`) para que el workflow reutilizable `.github/workflows/agent-runner.yml` esté disponible.
2. En el repositorio objetivo donde quieres trabajar desde el celular:
   - Copia `.github/workflows/templates/devpulse.yml` en `.github/workflows/devpulse.yml` y reemplaza `<OWNER>/DevPulse` por tu repositorio real.
   - En **Settings → Secrets and variables → Actions**, añade:
     - `GEMINI_API_KEY`: tu clave gratuita de Google AI Studio.
     - `DEVPULSE_WEBHOOK_HMAC_SECRET`: el mismo valor de `WEBHOOK_HMAC_SECRET` configurado en `apps/api`.

---

## Paso 5 — Conectar desde tu celular

1. En la app móvil (**Sesiones** → pill **`Demo`** en la cabecera, o **Ajustes → Conectar**):
   - Verifica la **URL del backend** y pulsa **«Guardar URL y probar conexión»** (debe mostrar `Conectado a devpulse-api`).
   - Pulsa **«Conectar con GitHub (OAuth)»**.
2. Una vez conectado:
   - El pill superior pasa a verde (**`API`**).
   - **Repos** muestra tus repositorios reales y cuáles ya tienen `.github/workflows/devpulse.yml`.
   - **+ Nueva sesión** crea la rama en GitHub (bloqueando siempre `main`/`master`), dispara el agente en GitHub Actions y hace polling automático cada 4 s hasta recibir el callback HMAC + Expo Push.
   - **Revisar cambios** consulta `GET /repos/{owner}/{repo}/compare/{base}...{head}` antes de abrir PR.
   - **Crear PR** y **Aprobar y hacer Merge** ejecutan el flujo real en GitHub **conservando siempre la rama de trabajo**.

> **Nota sobre voz *on-device*:** `apps/mobile` ya incluye el adaptador de `expo-speech-recognition` con permisos en `app.json`. En **Expo Go** usa un fallback seguro (puedes usar el micrófono del teclado del teléfono o editar el texto); para activar el botón nativo de dictado continuo *on-device*, compila un **Expo Dev Build** (`npx eas build --profile development --platform android`).

---

## Escalar a compañeros (v2 multi-tenant)

El backend ya aísla todas las consultas por `userId` y cifra claves BYOK con AES-256-GCM:
1. Vacía `ALLOWED_GITHUB_LOGINS` (o añade sus usuarios de GitHub).
2. Cada compañero inicia sesión con su propia cuenta de GitHub, instala el workflow `devpulse.yml` en sus repos y guarda su propia clave BYOK en **Ajustes → Proveedor de IA**.
