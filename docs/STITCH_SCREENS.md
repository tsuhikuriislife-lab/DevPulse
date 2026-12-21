# DevPulse — Referencia de Pantallas en Stitch

El diseño visual completo de las 6 pantallas de **DevPulse** (`390×884` móvil, idioma español) está alojado en **Google Stitch** y también cuenta con snapshots HTML locales en [`docs/stitch/screens/`](stitch/screens/) para facilitar el paso de diseño a React Native (`design-to-code`).

- **Proyecto Stitch:** [DevPulse en Stitch](https://stitch.google.com/projects/18174896663918717720)
- **Project ID:** `18174896663918717720`
- **Sistema de diseño:** [`docs/DESIGN.md`](DESIGN.md) (Stitch node `node_13440874879850321503`)

---

## Inventario de pantallas

| # | Pantalla | Stitch Node ID | Snapshot local | Propósito y elementos clave |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Sesiones** | `node_14725529238352147112` | [`Sesiones.html`](stitch/screens/Sesiones.html) | Bandeja principal con filtros (`Todas`, `En curso`, `Revisar`, `Error`, `PR abierto`), tarjetas por repo/rama/commits/checks, FAB `+ Nueva sesión` y navegación inferior (`Sesiones`, `Repos`, `Ajustes`). |
| 2 | **Nueva sesión** | `node_203921798755795890` | [`NuevaSesion.html`](stitch/screens/NuevaSesion.html) | Selector de repositorio y rama base, opción `+ Crear nueva rama` (ej. `feat/filtro-fechas`), campo editable de instrucción, botón prominente de dictado *on-device* y botón `Iniciar sesión`. |
| 3 | **Sesión · contexto** | `node_7888063595036992593` | [`SesionContexto.html`](stitch/screens/SesionContexto.html) | Hilo conversacional persistente entre usuario y agente con cabecera `main → feat/filtro-fechas`, acceso directo a `Revisar cambios`, tarjetas de commit/resumen/estado de tests y barra inferior fija para iterar por voz o texto. |
| 4 | **Revisar cambios** | `node_489563632772000794` | [`RevisarCambios.html`](stitch/screens/RevisarCambios.html) | Comparación `main...feat/filtro-fechas` **antes de abrir PR**: pestañas (`Resumen`, `Archivos`, `Tests & Logs`), bloque de checks, error de test legible con botón *«Pedir al agente que lo arregle»*, visor de *diff* móvil y barra inferior `Iterar` / `Crear PR` / `Descartar`. |
| 5 | **PR #42** | `node_10726996727433521831` | [`DetallePR.html`](stitch/screens/DetallePR.html) | Vista del Pull Request creado al finalizar la tarea: checks en verde, resumen consolidado, comentarios del PR, aviso explícito de que **la rama se conservará en GitHub tras el merge** y botones `Aprobar y hacer Merge`, `Seguir iterando` y `Cerrar PR`. |
| 6 | **Repos y Ajustes** | `node_1725634526942439193` | [`ReposAjustes.html`](stitch/screens/ReposAjustes.html) | Cuenta GitHub conectada (`@mateo`), lista de repos y estado del workflow de DevPulse (`Configurado` / `Pendiente configurar`), configuración de **Gemini API (Google AI Studio · BYOK)** y toggles de preferencias. |

---

## Notas para la implementación en React Native

- Usar los archivos HTML de `docs/stitch/screens/` y `docs/DESIGN.md` como referencia directa de jerarquía, espaciado, badges y estados.
- No introducir texto en inglés en la interfaz de usuario; mantener solo identificadores técnicos en su forma original con `JetBrains Mono`.
- Garantizar áreas seguras (`SafeAreaView`) en cabeceras fijas y barras de acción inferiores, especialmente en el teclado de la pantalla de **Sesión** y **Nueva sesión**.
