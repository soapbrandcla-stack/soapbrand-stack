# Misiones diarias («El parte») — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Estado (16/12/2026):** propuesta. **Requiere** el plan de cuentas de cliente terminado (sesión por email) y, para la Task 5, el canje de llaves de la Fase F.

**Goal:** Que quien tiene sesión fiche cada día, responda la pregunta del parte y gane sellos, pieles y, por constancia, una llave nominal del próximo drop, sin ningún descuento.

**Architecture:** Tablas `missions`, `mission_done`, `rewards` y dos columnas en `drop_keys`/`drops`. El día lo decide la base en `Europe/Madrid`. Funciones `mission_*` solo para `service_role`, llamadas por el servidor con el email de `currentAccount()`. Reglas puras (semana completa, progreso a la llave, textos) en `src/modules/missions/`. La lavandería lee las pieles desbloqueadas de la cuenta.

**Tech Stack:** Next 16, TypeScript, Supabase, Vitest + PGlite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-misiones-diarias-design.md`

## Global Constraints

- Ninguna recompensa tiene valor monetario ni se canjea por descuento.
- El día de una misión lo calcula la base (`(now() at time zone 'Europe/Madrid')::date`); el navegador nunca manda la fecha.
- La respuesta correcta de una pregunta nunca sale de la base.
- Lo que se puede trucar en el navegador (la sala) no cuenta para la llave.
- Llaves de misión: ligadas al email, una por email y drop, dentro del cupo `drops.mission_key_share`.
- Sin rachas que se pierdan; un día de baja por semana.
- Migración nueva; funciones con `security definer`, `search_path = ''`, permisos como en el plan de cuentas.

## Review Focus

1. Dos llamadas seguidas a `mission_clock_in` el mismo día → un solo fichaje; a las 23:59 y 00:01 de Madrid → dos días distintos (también en el cambio de hora).
2. La pregunta: un intento por día; la respuesta no está en ninguna respuesta HTTP.
3. El cupo de llaves no se supera ni con dos semanas cerradas a la vez (candado).
4. Una cuenta de menos de 28 días no recibe llave aunque tenga 4 semanas.
5. La lavandería sigue funcionando sin sesión (pieles bloqueadas como hoy).

---

### Task 1: Reglas puras

**Files:** Create `web/src/modules/missions/domain.ts`; Test `web/tests/unit/missions.test.ts`

**Interfaces — Produces:**
- `type DayMark = 'fichado' | 'baja' | 'falta' | 'pendiente'`
- `weekMarks(clockIns: string[] /* YYYY-MM-DD */, weekStart: string, today: string): DayMark[]` (7 elementos; el primer hueco sin fichar de la semana es `baja`, los demás pasados `falta`).
- `isWeekComplete(marks: DayMark[]): boolean` (≥ 5 `fichado`).
- `keyProgress(completeWeeks: number, accountAgeDays: number): { weeks: number; needed: 4; eligible: boolean }`.
- `clockInCopy(at: Date): string` (la broma de §4 de la spec, con la hora en `Europe/Madrid`).

- [ ] Tests: semana con 5 fichajes → completa; con 4 y una baja → no; la baja es solo una aunque falten dos días; `keyProgress(4, 27).eligible === false`, `keyProgress(4, 28).eligible === true`; `clockInCopy` con 10:42 contiene «10:42».
- [ ] Implementar · tests PASS · commit.

### Task 2: Esquema y fichaje

**Files:** Create `web/supabase/migrations/20261219090000_misiones.sql`; Test `web/tests/unit/db/missions.test.ts`

**Interfaces — Produces:** tablas de la spec §5; `missions_today(p_email text) returns jsonb`; `mission_clock_in(p_email text) returns jsonb`.

- [ ] Test permisos: `anon`/`authenticated` sin acceso a tablas ni funciones.
- [ ] Test: `mission_clock_in` dos veces → una fila en `mission_done`.
- [ ] Test zona horaria: con `now()` simulado a las 22:30 UTC de un día de julio (00:30 en Madrid, horario de verano) el día es el siguiente; a las 23:30 UTC de un día de enero (00:30 en Madrid) también.
- [ ] Test: `missions_today` sin misiones preparadas → solo «fichar».
- [ ] Implementar · tests PASS · commit.

### Task 3: Preguntas del parte

**Files:** Modify la migración; Test `web/tests/unit/db/missions-question.test.ts`

**Interfaces — Produces:** `mission_answer(p_email text, p_mission uuid, p_choice int) returns jsonb`; `admin_mission_save(p_data jsonb) returns uuid` (dueño, tienda; recibe la respuesta correcta en claro y guarda solo el hash con la sal de `settings`); `admin_missions(p_from date, p_to date) returns jsonb`.

- [ ] Test: respuesta correcta → `{ ok: true }` y sello; segunda llamada el mismo día → `already_answered` sin cambiar el resultado.
- [ ] Test: `missions_today` y `admin_missions` no devuelven `answer_hash` ni la respuesta.
- [ ] Test: pregunta de otro día → `not_today`.
- [ ] Test: batería de perfiles en `admin_*`.
- [ ] Implementar · tests PASS · commit.

### Task 4: Semanas y recompensas cosméticas

**Files:** Modify la migración; Modify `web/src/room/chars.ts` (pieles nuevas con `locked: true`, dibujo TODO-MATERIAL), `web/src/app/api/room/route.ts`; Test `web/tests/unit/db/missions-rewards.test.ts`, `web/tests/unit/room-logic.test.ts`

**Interfaces — Produces:** `missions_grant_week(p_email text)` (privada, la llama `mission_clock_in`); `GET /api/room` añade `unlocked: string[]` cuando hay sesión.

- [ ] Test: el quinto fichaje de la semana concede una piel (la siguiente de la lista) una sola vez (`unique (email, kind, ref)`).
- [ ] Test (sala): una piel con `locked: true` que está en `unlocked` se puede elegir; sin sesión, todo como hoy.
- [ ] Implementar · tests PASS · commit.

### Task 5: Llave por constancia

**Files:** Modify la migración (`drop_keys.bound_email`, `drop_keys.source`, `drops.mission_key_share`); Test `web/tests/unit/db/missions-key.test.ts`

- [ ] Test: 4 semanas completas y cuenta de 30 días con drop en `anunciado` con cupo → una fila en `drop_keys` con `bound_email` y `source = 'mision'`, y una en `rewards`.
- [ ] Test: cupo agotado → sello «llave pendiente», sin llave.
- [ ] Test: canje de una llave con `bound_email` desde otro email → rechazado (sobre la función de canje de la Fase F).
- [ ] Implementar · tests PASS · commit.

### Task 6: Páginas

**Files:** Create `web/src/app/(tienda)/expediente/parte/page.tsx`, `web/src/components/expediente/{Parte.tsx,ParteHoy.tsx}`, `web/src/modules/missions/actions.ts`; Modify `web/src/app/(tienda)/page.tsx` (tarjeta «PARTE DE HOY»)

- [ ] Rejilla como `<table>` con texto en cada celda; preguntas como `fieldset` + `radio`; resultado con `role="status"`.
- [ ] Sin sesión, la tarjeta de portada lleva a `/expediente`.
- [ ] e2e en modo demo: fichar, responder, ver el sello; axe sin violaciones.
- [ ] Implementar · commit.

### Task 7: Panel y verificación

**Files:** Create la vista «Misiones» dentro de Contenido web (rol dueño y tienda); Modify `web/src/modules/panel/roles.ts` si hace falta sección propia (con test)

- [ ] Preparar la semana (7 preguntas con opciones y correcta), ver uso (`admin_missions_stats`) y llaves emitidas por drop.
- [ ] `pnpm test && pnpm typecheck && pnpm build && pnpm e2e` PASS · commit.
