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

### Hecho (cierre 23:55 UTC)
Fusionados en `claude/expediente-fase-1`: #2 seguridad Next · #3 lint · #4 Market de portada · #5 CI · #6 e2e+axe+foco · #7 webhook→Market · #8 Dependabot · #9 fuentes+CLS · #10 imágenes · #11 Lighthouse CI · #12 SEO · #14 checkout métodos de pago.
Estado final de la base: lint 0 errores (4 avisos `<img>`), 164 unitarias, 82 e2e (2 saltadas), build y typecheck verdes, `pnpm audit` sin avisos, CI (check + lighthouse) verde.
Informe completo: `docs/turnos/2026-12-15-informe.md`.

### Siguiente
1. e2e checkout hasta Stripe (necesita secretos de test).
2. Fotos de producto con `next/image` + `remotePatterns`.
3. Barra del expediente más corta en móvil (pendiente de aprobación de diseño).
4. Imagen Open Graph.
5. Menos JS en la portada (TBT) para margen en Lighthouse.

### Bloqueos
- e2e con pago real de test: faltan secretos de test (ver informe).
- Dependabot solo se activa desde `main`.
- PayPal y Bizum: activar en el panel de Stripe; Bizum pide NIF visible (`[NIF PENDIENTE]`).

### Supuestos
- Las tareas del plan sin marcar (`- [ ]`) se dan por hechas porque el código y sus tests existen y pasan (commit `6c0e547`).
- Precios y nombres de la semilla (`src/data/seed.ts`) son datos de ejemplo del modo demo que ya estaban; no se tocan ni se inventan nuevos.

---

## Fase 2 · turno autónomo 2026-12-16 (15:30 UTC →)

Rama base: `claude/fase-2` (sale de `main` en `c7c410c` + spec del back-office `fa797c3`). Cada tarea en `claude/f2-2026-12-16-<tarea>` con PR hacia `claude/fase-2`.

### Punto de partida (`claude/fase-2`, `fa797c3`)
- `pnpm lint` verde · `pnpm test` 19 ficheros, 164 pruebas verde · `pnpm build` verde · `pnpm typecheck` verde · `pnpm e2e` 82 pasan, 2 saltadas.

### Inventario del back-office (spec `2026-12-15-backoffice-crm-design.md`, canvas de 15 paneles)
| # | Panel | Estado al empezar | Dónde |
|---|---|---|---|
| — | Menú | Hecho | PR #13 (`PanelNav`), sin fusionar |
| 00 | Acceso | Hecho | PR #13: correo → código del correo → código TOTP (aal2) |
| 01 | Inicio | Parcial | PR #13: saludo, customs, lo urgente, clientes. Faltan ventas y margen |
| 02 | Pedidos | Pendiente | Tabla `orders` existe (tienda); falta panel, estados y `admin_*` |
| 03 | Pedido | Pendiente | Falta ficha, seguimiento y reembolso |
| 04 | Market y stock | Pendiente | `products`/`variants` existen; falta panel |
| 05 | Pieza | Pendiente | Falta alta/edición, fotos, coste y margen |
| 06 | Colecciones y drops | Pendiente | `drops`, `drop_keys` y `waitlist` existen; falta gestión |
| 07 | Customs (embudo) | Hecho | PR #13. Falta arrastrar tarjetas (bloque 3) |
| 08 | Custom | Hecho | PR #13. Faltan enlace de señal y PDF (bloque 3) |
| 09 | Clientes | Hecho | PR #13. Falta correo a segmento (bloque 3) |
| 10 | Cliente | Hecho | PR #13 |
| 11 | Taller | Pendiente | — |
| 12 | Finanzas | Pendiente | — |
| 13 | Contenido web | Pendiente | — |
| 14 | Ajustes | Pendiente | — |

### Cola del turno (orden de la misión)
- **Bloque 0** · 1 Dependabot y CI a `claude/fase-2` · 2 PR #13 a `claude/fase-2` (merge desde `main`, revisión de código y seguridad) · 3 docs sin Bizum ni «Fase 1 en curso».
- **Bloque 1** · 4 Pedidos + Pedido · 5 Market y stock + Pieza · 6 Colecciones y drops (llaves con hash, lista de espera) · 7 Inicio con ventas y margen.
- **Bloque 2** · 8 Taller · 9 Finanzas · 10 Contenido web · 11 Ajustes y equipo.
- **Bloque 3** · 12 enlace de señal · 13 PDF del presupuesto · 14 correos a segmentos (vista previa) · 15 arrastrar tarjetas.
- **Bloque 4** (solo specs y planes, un PR en borrador) · 16 cuentas de cliente · 17 cola del drop · 18 misiones diarias · 19 easter eggs en envíos · 20 Daniel con IA.
- Si sobra: JS de la portada (TBT) y `as unknown as` de `PAYMENT_METHODS`.

### Decisiones y supuestos del turno
- **Dependabot**: GitHub solo lee `.github/dependabot.yml` de la rama por defecto (`main`). El cambio a `target-branch: claude/fase-2` va en esta rama y se activará cuando la Fase 2 llegue a `main`. Por eso **no cierro** los 5 PR viejos (#17–#21): si los cierro ahora, Dependabot los reabriría contra `claude/expediente-fase-1` (lo que dice `main`) o los daría por ignorados. Se cierran cuando el cambio esté en `main`.
- Preguntas hechas al dueño al empezar (sin respuesta, se sigue con el supuesto): acceso en 3 pasos como el PR #13; precios con IVA 21 % incluido; fotos de piezas en Supabase Storage (bucket público de lectura, escritura solo desde el panel).
- El canvas aún enseña Bizum en Ajustes y Finanzas: en el panel no aparece (se quitó a propósito, PR #16).
- **Correos a segmentos (tarea 14): el envío real está desactivado en esta fase.** Solo vista previa y borradores; el botón «Enviar» está deshabilitado con el texto «El envío real está desactivado en esta fase: solo vista previa.» y no hay ninguna llamada a Resend (ni para pruebas: «Enviarme una prueba» solo existe en modo demo y solo avisa).

### Hecho en este turno
- **#22** casa en orden (Dependabot y CI a `claude/fase-2`, inventario, docs sin Bizum): fusionado.
- **#13** panel y CRM (acceso, Inicio parcial, Clientes, Cliente, Customs, Custom): revisión de código y de seguridad (2 críticos, 13 importantes), arreglos y segunda revisión (14 arreglados, 1 parcial: `/customs` sin límite por IP). Fusionado.
- **#24** Bloque 4: 5 specs y planes, 2 prototipos. Borrador para aprobar.
- **Pedidos (02) y Pedido (03)**: rama `claude/f2-2026-12-16-pedidos`. Revisión (1 crítico de stock fantasma, 3 importantes de reembolsos y webhook), arreglos y segunda revisión (1 importante nuevo, arreglado). 318 unitarias, 137 e2e.
- 17:01–19:54 UTC: el límite de uso cortó el trabajo de los subagentes; se retomó sin pérdida (no había commits a medias).
- **Taller (11)**: rama `claude/f2-2026-12-17-taller` (sin PR). Órdenes de trabajo (pedido, custom con su pieza o reposición), fases con las mismas reglas en SQL y TS, fichaje (un abierto por persona, sin solapes, nunca en una orden hecha), horas fichadas → horas reales de las piezas del custom y rentabilidad del CRM, materiales con movimientos y «Pedir lo marcado» que solo genera la lista. Pantallas móvil primero (tablero apilado con «Pasar a…», fichar rápido), «Taller esta semana» en Inicio y «Pasar a taller» desde el pedido. Al pagar no se crea ninguna orden sola. 544 unitarias (44 ficheros), 228 e2e (6 saltadas). Capturas `panel-taller*-{375,1440}.png`. Un implementador anterior quedó cortado por el límite de uso con la migración sin commitear; se revisó, se probó y se commiteó sin cambios.
- **Finanzas (12)**: rama `claude/f2-2026-12-18-finanzas` (sobre Taller, sin PR). Solo el dueño (aal2). Margen real por pedido (neto de reembolsos, sin IVA, materiales y packaging, horas × tarifa, comisión estimada 1,5 % + 0,25 €; envío «Sin dato») y por custom (horas reales fichadas); cuenta del mes, trimestre o año con comparativa; cobros por método (tarjeta, PayPal, Link; sin Bizum; el método se guarda desde `charge.succeeded`); aparta para impuestos (IVA del trimestre, estimación); margen por colección y canal; gastos con alta, edición y borrado auditados; CSV para la gestoría auditado y a prueba de fórmulas; «Margen medio» real en Inicio. Capturas `panel-finanzas*-{375,1440}.png` y `panel-inicio-*`. Pendiente: guardar la comisión real de Stripe y unificar la rentabilidad de la ficha del custom.
- **Contenido web (13)**: rama `claude/f2-2026-12-18-contenido` (sobre Finanzas, sin PR). Dueño y tienda (aal2); el taller no. Ocho secciones del canvas con «cuándo se cambió»; campos con su pista y su máximo; lista cerrada de 12 claves con las mismas reglas en TS y SQL (texto plano, recorte, límite, obligatorios; «Error de pago» con aviso fijo y nunca vacío); el neón, de solo lectura; los legales, solo enlazados («Sin bromas · revisado fuera del panel»). Borrador por campo, «Publicar cambios» por sección (guarda lo escrito y publica, en una transacción; nunca pisa el borrador de otra persona y avisa si alguien cambió el mismo texto mientras se editaba), historial con antes/después desde `private.audit` y «Volver a esta versión» (crea borrador), vista previa con las clases de la tienda. La tienda lee lo publicado en el servidor (clave pública, caché con etiqueta que invalida la publicación, 0,7 s como mucho y un minuto sin preguntar tras un fallo) y, sin Supabase o si falla, pinta sus textos de siempre: no cambia nada a la vista. Capturas `panel-contenido*-{375,1440}.png`. Migración `20261218100000_panel_contenido.sql`.

- **Ajustes y equipo (14)**: rama `claude/f2-2026-12-19-ajustes` (sobre Contenido, sin PR). Solo el dueño (aal2). Equipo con «Código 2 pasos» desde `auth.mfa_factors`; cambiar rol y desactivar/reactivar (nunca a uno mismo ni dejando la tienda sin dueño activo, también por SQL); invitar sin correo (invitación de 7 días, texto para pasarlo a mano, revocable) y canje con aal2 enganchado a `/panel/acceso`; «Qué ve cada rol» generado desde `roles.ts` (Tienda no ve el Taller, como dice la spec); cobros de Stripe con «Modo test»/«Sin configurar»/aviso de clave real sin enseñar la clave y sin Bizum; envíos y tarifa de taller editables (límites en TS y SQL) que cobra el checkout (`private.shipping_cents` lee `settings`) y enseña la tienda; datos de empresa solo internos. Todo auditado en `private.audit`. Capturas `panel-ajustes*-{375,1440}.png`. Migración `20261219090000_panel_ajustes.sql`. Tras la revisión: la invitación guarda su cuenta de Auth y solo esa la canjea; al revocar o caducar se borran las cuentas que el panel preparó y nunca se canjearon; importes fuera de límites se ignoran al leer; trigger del último dueño a prueba de carreras; una sola entrada de registro por cambio de staff; `rk_test_` es modo test; la lavandería dice las tarifas de Ajustes.
- **Customs · bloque 3 (a)**: rama `claude/f2-2026-12-19-customs-b3` (sobre Ajustes, sin PR). Dueño y tienda (aal2). **Arrastrar tarjetas** en el tablero con ratón y con teclado (botón «Mover»: Espacio/Enter coge, ←/→ columna, Enter suelta, Escape cancela; anuncios `aria-live`), la base decide (`admin_crm_custom_move`) y si dice que no la tarjeta vuelve con el mensaje de `domain.ts`; «Perdido» lleva al formulario de mover con el motivo; sin arrastre en móvil ni sin JS. **Presupuesto PDF** en `/panel/customs/[id]/presupuesto`: hoja A4 que se guarda como PDF desde el diálogo de impresión (sin generar PDF en el servidor), papel blanco, base + IVA 21 % + total, señal y pendiente, condiciones sin Bizum y con «Los customs no admiten desistimiento», empresa de Ajustes sin NIF (`[PENDIENTE]`), validez `TODO-MATERIAL`. **Enlace de pago** (Stripe Payment Link, solo `sk_test_`) por la señal o el pendiente, uno por importe, sin correos (enlace para copiar, quién y cuándo, desactivar), y cobro por el webhook (`checkout.session.completed` con `payment_link`) idempotente y auditado, con el importe de Stripe, que pasa de «Presupuesto enviado» a «Aceptado · señal» por la misma regla (`private.custom_move`). Migración `20261219100000_panel_customs_pagos.sql`. Capturas `panel-customs-arrastrar`, `panel-custom-presupuesto` y `panel-custom-enlace` a 375 y 1440.
- **Correos a segmentos (tarea 14), solo vista previa**: rama `claude/f2-2026-12-19-segmentos` (sobre Customs · bloque 3, sin PR). Dueño y tienda (aal2). Desde `/panel/clientes`, «Escribir a este segmento» → `/panel/clientes/correo?segmento=…`: «N personas del segmento · M con permiso para recibirlo · se excluyen K sin permiso» (solo consentimiento vigente y fichas sin suprimir), como mucho 5 correos enmascarados (`a•••@dominio`), nunca la lista; asunto (≤ 78) y cuerpo en texto plano (≤ 4.000, párrafos, sin HTML) con la vista previa Expediente al lado (móvil: debajo) que sigue lo que se escribe, con quién envía, por qué lo recibe y el enlace de baja; «Guardar borrador» (asunto, cuerpo, segmento, quién, cuándo y el recuento con permiso de ese momento, sin correos), listado y borrar, todo auditado; «Enviar» desactivado. Recuento en SQL con las mismas reglas de segmento que TS (test de paridad). Migración `20261219110000_panel_campanas.sql`. Capturas `panel-clientes-correo` y `panel-clientes-correo-vacio` a 375 y 1440.

- **Correos a segmentos** (PR #33): vista previa con consentimiento vigente, sin envío real. Fusionado.
- **Cierre (19/12)**: los 15 paneles están en `claude/fase-2` (PR #22, #13, #25–#33 fusionados). Informe: [`2026-12-16-informe-fase-2.md`](2026-12-16-informe-fase-2.md). PR #23 (`claude/fase-2` → `main`) sigue en borrador con el informe arriba. Último estado: lint 0 errores, 909 unitarias, build y typecheck verdes, e2e 356 pasan.

### Bloqueos
- Nada bloquea el código. Para probar de verdad falta la configuración del dueño (Supabase de test, Auth con TOTP, Stripe test y secretos): lista completa en el informe.
- Antes de activar correos a segmentos hace falta una ruta de baja de marketing firmada.
- Preguntas abiertas del bloque 4 en el PR #24.
