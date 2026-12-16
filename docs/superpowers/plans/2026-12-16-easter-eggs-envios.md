# Easter eggs en los envíos — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Estado (16/12/2026):** propuesta. **Requiere** el bloque Control (Taller: `materials`, `work_orders`) y el bloque Operación (estados de pedido «preparando» y «enviado»). Los huevos digitales requieren además las cuentas de cliente. Si al empezar no existen `materials` o `work_orders`, **parar y preguntar**: no se crean aquí.

**Goal:** Que cada pedido salga con una sorpresa propuesta por reglas, con coste copiado al pedido, que el taller confirma en la orden de trabajo, y que las sorpresas digitales se canjeen solo por el email del pedido.

**Architecture:** Tablas `eggs` y `order_eggs` (más dos claves en `settings`). Las reglas viven en TypeScript puro (`src/modules/eggs/rules.ts`) y en SQL (`admin_eggs_assign`) con un test que comprueba que coinciden, como `canMove` en el CRM. Stock y mínimos en `materials`. Canje público por `egg_redeem` (solo `service_role`) tras comprobar la sesión del expediente.

**Tech Stack:** Next 16, TypeScript, Supabase, Vitest + PGlite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-easter-eggs-envios-design.md`

## Global Constraints

- Ningún precio, coste ni existencia inventado: el catálogo empieza vacío en producción; la demo usa `TODO-MATERIAL` como nombre y coste 0.
- El coste se copia a `order_eggs.cost_cents` al proponer; cambiar el catálogo no cambia pedidos pasados.
- La suma de costes de un pedido nunca supera el presupuesto de la regla 1 (§4 de la spec) (salvo que el taller añada a mano, que queda marcado como `taller`).
- La sorpresa no aparece en la ficha, el correo del pedido ni `/pedido`.
- Códigos digitales: ≥ 8 caracteres de un alfabeto sin ambiguos (sin `0/O/1/I`), un solo uso, guardados como hash.
- Permisos: dueño y taller gestionan; tienda puede proponer (`admin_eggs_assign`) pero no tocar el catálogo. Funciones con `private.require_role` y aal2.

## Review Focus

1. Idempotencia: llamar dos veces a `admin_eggs_assign` no duplica sorpresas ni baja el stock dos veces.
2. «Nunca la misma física al mismo email», también con mayúsculas o espacios en el email del pedido.
3. Presupuesto: con margen desconocido se usa solo el tope fijo.
4. Cancelación o reembolso antes de enviar → stock devuelto.
5. Canje: email distinto al del pedido → `not_yours`; segundo canje → `used`.
6. Reglas en TS y SQL dicen lo mismo (test cruzado).

---

### Task 1: Reglas puras

**Files:** Create `web/src/modules/eggs/rules.ts`; Test `web/tests/unit/eggs-rules.test.ts`

**Interfaces — Produces:**
- `type Egg = { id: string; slug: string; kind: 'fisica' | 'digital'; unitCostCents: number; minutes: number; rule: EggRule; rareOneIn: number | null; available: number | null; active: boolean; position: number }`
- `type EggContext = { isFirstOrder: boolean; isCustom: boolean; receivedPhysical: string[] /* slugs */; marginCents: number | null; hasOffcutOf: boolean; roll: number /* 0..1, inyectado */ }`
- `eggCost(e: Egg, rateCents: number): number` (material + minutos × tarifa/60).
- `budgetCents(ctx: EggContext, cfg: { capCents: number; marginShare: number }): number`.
- `proposeEggs(eggs: Egg[], ctx: EggContext, cfg, rateCents: number): { egg: Egg; reason: string }[]` (máx. una física y una digital).

- [ ] Tests: primer pedido → pegatina + QR; repite con retal → retal; repite sin retal y ya recibió calcetín → parte de horas; custom → nota manuscrita; `roll` < 1/N con existencias → calcetín de oro; sin existencias de nada → `[]`; presupuesto 0,50 € y retal de 0,60 € → siguiente que cabe; margen `null` → solo tope fijo.
- [ ] Implementar · tests PASS · commit.

### Task 2: Esquema y asignación en la base

**Files:** Create `web/supabase/migrations/2026122xxxxxxx_sorpresas.sql`; Test `web/tests/unit/db/eggs.test.ts`

**Interfaces — Produces:** tablas y funciones de la spec §7 (`admin_eggs`, `admin_egg_save`, `admin_eggs_assign`, `admin_egg_change`, `admin_egg_remove`, `admin_egg_packed`, `admin_eggs_stats`).

- [ ] Test permisos: batería de perfiles; tienda puede `admin_eggs_assign` y no `admin_egg_save`.
- [ ] Test: `admin_eggs_assign` dos veces → mismas filas, stock de `materials` bajado una vez.
- [ ] Test cruzado: para una tabla de 20 contextos, `proposeEggs` (TS) y `admin_eggs_assign` (SQL) eligen los mismos slugs.
- [ ] Test: pedido pasado a `refunded` o `cancelled` con sorpresa sin `packed_at` → stock devuelto y `removed_at` puesto.
- [ ] Test: cambio y quita del taller dejan rastro en `private.audit`.
- [ ] Implementar · tests PASS · commit.

### Task 3: Canje digital

**Files:** Modify la migración (`egg_redeem`); Create `web/src/app/(tienda)/lavadora/[codigo]/page.tsx`, `web/src/modules/eggs/actions.ts`; Test `web/tests/unit/db/eggs-redeem.test.ts`, `web/tests/unit/eggs-code.test.ts`

**Interfaces — Produces:** `newEggCode(): { code: string; hash: string }`; `redeemEgg(form: FormData)` (acción, usa `currentAccount()`).

- [ ] Tests: `newEggCode().code` cumple `^[A-HJ-NP-Z2-9]{8}$`; `egg_redeem` con email del pedido → `{ reward }` y `redeemed_at`; con otro email → `not_yours`; segunda vez → `used`; código inventado → `unknown` (mismo tiempo de respuesta, sin pistas).
- [ ] La página sin sesión explica qué es sin revelar el premio y ofrece entrar; con sesión, botón «Recoger» (POST, no GET).
- [ ] La recompensa `piel` se añade a `rewards` (misma tabla que misiones) para que la sala la desbloquee.
- [ ] Implementar · tests PASS · commit.

### Task 4: Taller

**Files:** Create `web/src/app/panel/(dentro)/taller/sorpresas/page.tsx`, bloque «Para la caja» en la orden de trabajo, `web/src/app/panel/(dentro)/taller/sorpresas/tarjeta/[id]/page.tsx` (imprimible); Modify `web/src/modules/panel/roles.ts` solo si hace falta

- [ ] Catálogo con alta y edición; presupuesto (tope y %) en la misma pantalla; coste medio de 30 días.
- [ ] Orden de trabajo: casillas reales con etiqueta, cambiar, quitar, añadir nota manuscrita.
- [ ] Aviso al pasar a «enviado» con sorpresas sin marcar (en la acción de envío del bloque Operación).
- [ ] Tarjeta imprimible con el código en texto y en QR (SVG generado en el servidor, sin dependencias externas si es viable; si no, decidir librería en la PR).
- [ ] Modo demo con una sorpresa `TODO-MATERIAL`.
- [ ] Implementar · commit.

### Task 5: Finanzas y verificación

**Files:** Modify la vista de Finanzas (bloque Control) para sumar `order_eggs.cost_cents` como coste del pedido; Create `web/tests/e2e/sorpresas.spec.ts`

- [ ] Test: el margen del pedido en Finanzas resta el coste de sus sorpresas.
- [ ] e2e en modo demo: orden de trabajo con «Para la caja», marcar, imprimir tarjeta; canje en `/lavadora/<código>`; axe sin violaciones.
- [ ] `pnpm test && pnpm typecheck && pnpm build && pnpm e2e` PASS · commit.
