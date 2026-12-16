# Expediente · fase 1 — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Estado (16/12/2026):** hecha y fusionada en `main` (PR #1). Bizum se quitó después a propósito (PR #16: exigiría publicar el NIF); los métodos de pago son tarjeta, Link y PayPal. Las menciones a Bizum de abajo son históricas.

**Goal:** La tienda `web/` con la identidad Expediente, las seis secciones y pago con PayPal y Bizum.

**Architecture:** Re-tema por variables CSS sobre las clases `tk-` existentes y clases nuevas `x-` para lo nuevo. Contenido editorial en `src/data/`. Catálogo, bolsa y checkout sin cambios salvo los métodos de pago.

**Tech Stack:** Next 16 (App Router), TypeScript, Supabase, Stripe Checkout, Resend, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-expediente-design.md`

## Global Constraints

- Paleta: fondo `#0a0a0a`, tarjeta `#111111`, línea `#262626`, texto `#e8e6e1`, secundario `#b4b1ab`, apagado `#9a9893`, neón `#ff3a2f`.
- Tipos: `IBM Plex Sans` (400/500/700), `IBM Plex Mono` (400/500), `Pinyon Script`.
- Eslogan exacto: `Are you sure you're going to wear this shit???`
- Toda animación se apaga con `prefers-reduced-motion: reduce`.
- Precio, stock y total siguen saliendo de la base (`checkout_create`).

## Review Focus

1. Catálogo vacío o en modo demo: la portada y el Market no se rompen y dicen que no queda nada.
2. Una pieza con 0 unidades nunca muestra «La quiero»; aparece en Archivo como VENDIDA.
3. Formulario de customs sin Resend configurado: no da error 500, enseña el email.
4. Móvil (390 px): pestañas del menú, tarjetas y hero sin desbordar.
5. La lavandería en `/lavanderia` sigue montando y desmontando limpia (e2e existentes, con la ruta nueva).

---

### Task 1: Pago con PayPal y Bizum

**Files:** Modify `web/src/modules/payments/stripe.ts`, `web/tests/unit/stripe.test.ts`

- [ ] Test: `expect(p.allowed_payment_method_types).toEqual(['card', 'link', 'paypal', 'bizum'])`
- [ ] `checkoutSessionParams` devuelve esa lista (los dos confirman al momento; siguen fuera los diferidos).
- [ ] `pnpm test tests/unit/stripe.test.ts` → PASS · commit.

### Task 2: Contenido editorial y reglas de Market

**Files:** Create `web/src/data/colecciones.ts`, `web/src/data/expediente.ts`, `web/src/modules/catalog/market.ts`; Test `web/tests/unit/market.test.ts`

**Interfaces — Produces:**
- `COLECCIONES: Coleccion[]`, `coleccion(slug: string): Coleccion | null` con `Coleccion = { slug, nombre, carpeta, resumen, looks: Foto[], piezas: PiezaColeccion[] }`.
- `marketItems(view: CatalogView): MarketItem[]` (comprables con stock, ordenados por menos unidades) y `archiveItems(view: CatalogView): MarketItem[]` (sin stock o de drops en archivo/agotado). `MarketItem = { product, left, total, label }`.
- `unitsLabel(left: number, total: number): string` → `'1/1'`, `'QUEDAN 3/10'`, `'VENDIDA'`.
- `watchers(slug: string): number` determinista 2–14 (decorativo).

- [ ] Tests: `unitsLabel(1,1)==='1/1'`, `unitsLabel(3,10)==='QUEDAN 3/10'`, `unitsLabel(0,5)==='VENDIDA'`; `watchers('x')` igual en dos llamadas y entre 2 y 14; con la semilla, ningún `marketItems` tiene `left===0` y todo producto con `available===0` está en `archiveItems`.
- [ ] Implementar · tests PASS · commit.

### Task 3: Identidad y marco

**Files:** Modify `web/src/app/globals.css`, `web/src/app/layout.tsx`, `web/src/components/Header.tsx`

- [ ] Variables `:root` a la paleta; `--sans`/`--mono`/`--script`; fondo negro con rejilla tenue; `.tk-floor` fuera.
- [ ] Cabecera: barra de expediente (fichaje en directo), pestañas `01 Colecciones … 06 Customs`, bolsa con `data-testid="bag-count"`.
- [ ] Pie con NIF `[PENDIENTE]` y métodos de pago.

### Task 4: Portada Expediente y lavandería a `/lavanderia`

**Files:** Modify `web/src/app/page.tsx`; Create `web/src/app/lavanderia/page.tsx`, `web/src/components/expediente/*`; Modify `web/tests/e2e/room*.spec.ts`, `web/src/app/sitemap.ts`

- [ ] Portada: hero con neón + parte de horas, franja, Market (`marketItems`), Colecciones, lavadora (próximo drop con llave), CTA Customs.
- [ ] e2e de la sala: `'/'` → `'/lavanderia'`.

### Task 5: Secciones

**Files:** Create `web/src/app/{colecciones,colecciones/[slug],biografia,grafico,archivo,market,customs}/page.tsx`, `web/src/modules/customs/{form.ts,actions.ts}`; Test `web/tests/unit/customs.test.ts`

- [ ] Test `validateCustom`: sin email válido → `{ ok:false, error:'email' }`; sin texto → `'texto'`; correcto → `{ ok:true }`.
- [ ] Acción de servidor: valida, manda por Resend si está configurado, redirige a `/customs?enviado=1` o `?error=…`.
- [ ] e2e: `/market`, `/archivo`, `/customs` responden 200 y tienen su `h1`.

### Task 6: Verificación

- [ ] `pnpm test && pnpm build && pnpm typecheck && pnpm e2e` (CI de GitHub en la rama).
