# Estado de turnos · web SOAPBRXND

> Fichero para retomar el trabajo si se pierde el contexto. Se actualiza al cerrar cada tarea.

## Turno de noche 2026-12-15 (22:37 UTC →)

### Punto de partida (rama `claude/expediente-fase-1`, `9e88e12`)
- `pnpm test`: 16 ficheros, 153 pruebas, **verde**.
- `pnpm build`: **verde** (Next avisa de vulnerabilidades en `next@16.4.4`; ver tarea N1).
- `pnpm typecheck`: **verde**.
- `pnpm e2e`: 48 pasan, 2 saltadas (escritorio y móvil), **verde**.
- **Lint: no existe** (no hay ESLint ni script `lint`). El comentario `eslint-disable` de `layout.tsx` apunta a que se quitó con Next 16 (`next lint` ya no existe).
- `pnpm audit --prod`: 7 avisos moderados de `next` (corregidos en `>=16.4.5`).
- CI (`.github/workflows/web.yml`) solo corre en PR/push a `dev` y `main`: los PR hacia `claude/expediente-fase-1` no pasan CI.

### Inventario del plan (`docs/superpowers/plans/2026-12-15-expediente-fase-1.md`)
| Tarea | Estado | Notas |
|---|---|---|
| 1 · PayPal y Bizum | Hecha | `PAYMENT_METHODS` en `stripe.ts`, test en `stripe.test.ts`. |
| 2 · Contenido y reglas de Market | Hecha | `market.ts`, `colecciones.ts`, `expediente.ts`, `market.test.ts`. |
| 3 · Identidad y marco | Hecha | Paleta, cabecera con fichaje y pestañas, pie con NIF `[PENDIENTE]`. |
| 4 · Portada y `/lavanderia` | Hecha con un fallo | La sección «05 Market» de la portada rellena con piezas VENDIDAS cuando hay menos de 6 disponibles: contradice la spec («solo piezas disponibles; lo agotado pasa al Archivo»). → tarea N2. |
| 5 · Secciones | Hecha | Páginas, `validateCustom`, e2e de `/market`, `/archivo`, `/customs`. |
| 6 · Verificación | A medias | Todo verde en local, pero la CI no corre en esta rama. → automatización A1. |

### Cola de la noche (orden de dependencia)
1. **N0 · Lint**: ESLint 9 + `eslint-config-next` (flat config) y script `pnpm lint`; dejarlo en verde. Hace falta para poder cumplir «build, lint, typecheck y tests».
2. **N1 · Seguridad**: `next` 16.4.4 → 16.4.6 (parche, mismas APIs; corrige los 7 avisos).
3. **N2 · Portada**: la sección Market solo enseña piezas disponibles; lo vendido, solo en Archivo. Test e2e.
4. **A1 · CI** para PR hacia `claude/**` y `main`: caché, lint, typecheck, unitarias, build, e2e.
5. **A2/A3 · e2e + axe**: ficha de pieza, Market sin agotadas, accesibilidad automática.
6. **A4 · Lighthouse CI** con presupuestos.
7. **A5 · Webhook**: test de «pago completado → pieza única vendida y fuera del Market».
8. **A6 · Script de imágenes** (AVIF/WebP).
9. **A7 · Dependabot** semanal agrupado.
10. Si queda tiempo: fuentes con `next/font`, datos estructurados (Product/Organization).

### Hecho
_(se rellena al cerrar cada tarea)_

### Bloqueos
_(ninguno por ahora)_

### Supuestos
- Las tareas del plan sin marcar (`- [ ]`) se dan por hechas porque el código y sus tests existen y pasan (commit `6c0e547`).
- Precios y nombres de la semilla (`src/data/seed.ts`) son datos de ejemplo del modo demo que ya estaban; no se tocan ni se inventan nuevos.
