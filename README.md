# DevPulse

Aplicación móvil en **React Native + Expo** para dirigir sesiones persistentes de agentes de programación sobre tus repositorios de **GitHub**, revisar *diffs*, commits y errores de tests desde el celular, e iterar hasta abrir el Pull Request.

## Características principales (v1)

- **Sesiones conversacionales con contexto persistente** asociadas a una rama de trabajo dedicada.
- **Dictado por voz *on-device*** (transcripción en el teléfono, sin enviar audio al servidor) y entrada de texto.
- **Gestión de ramas desde el móvil:** elige una rama existente o crea una nueva directamente en GitHub (con protección estricta sobre `main` / `master`).
- **Iteración limpia:** cada iteración hace `commit` + `push` en la rama; el **Pull Request** se crea una sola vez al finalizar el trabajo.
- **Revisión móvil completa:** comparación `base...head`, visor de *diff* adaptado a pantalla móvil, estado de build/lint/tests con extractos de error legibles y comentarios del PR.
- **Conservación de ramas:** las ramas de trabajo **siempre se conservan** tras hacer Merge.
- **Arquitectura preparada para escalar:** backend multi-tenant en Node.js + TypeScript + PostgreSQL, GitHub App y soporte BYOK multi-proveedor (arrancando con la capa gratuita oficial de **Gemini API**).

## Documentación del proyecto

- [`CLAUDE.md`](CLAUDE.md) — Contexto maestro, reglas no negociables y convenciones.
- [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) — Arquitectura técnica, flujos, modelo de datos y API.
- [`docs/DESIGN.md`](docs/DESIGN.md) — Sistema de diseño (colores, tipografía, espaciado y componentes).
- [`docs/STITCH_SCREENS.md`](docs/STITCH_SCREENS.md) — Referencia de las 6 pantallas diseñadas en [Stitch](https://stitch.google.com/projects/18174896663918717720).
- [`docs/ROADMAP_MVP.md`](docs/ROADMAP_MVP.md) — Plan de implementación paso a paso.
