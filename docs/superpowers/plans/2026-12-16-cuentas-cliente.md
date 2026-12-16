# Cuentas de cliente («Tu expediente») — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Estado (16/12/2026):** propuesta. No empezar hasta el OK del dueño a la spec y a sus preguntas abiertas 1–4.

**Goal:** Que un cliente entre con su email (sin contraseña), vea en una página sus pedidos, customs, listas de espera y comunicaciones, y ejerza acceso, portabilidad, rectificación, supresión y retirada del consentimiento.

**Architecture:** Acceso propio (código de 6 cifras + enlace por Resend) con sesión en cookie `httpOnly` cuyo hash vive en `account_sessions`. El servidor resuelve la cookie a un email verificado y llama a funciones `account_*` (`security definer`, solo `service_role`). `auth.users` sigue siendo solo del equipo. Las páginas viven en `src/app/(tienda)/expediente/`; la lógica pura en `src/modules/account/`.

**Tech Stack:** Next 16 (App Router, acciones de servidor), TypeScript, Supabase (Postgres + funciones), Resend, Vitest + PGlite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-cuentas-cliente-design.md`

## Global Constraints

- Migración **nueva**; las de `supabase/migrations/` no se editan.
- Toda función nueva: `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated`; las `account_*` solo a `service_role`, las `admin_*` a `authenticated` con `private.require_role(...)` y aal2. Toda tabla nueva con RLS activado y sin permisos para `anon`/`authenticated`.
- En la base solo hay **hashes** de códigos, enlaces y sesiones (sha256 con `ACCOUNT_SECRET` del servidor). Nunca el valor en claro, tampoco en logs ni en `private.audit`.
- Emails siempre `lower(btrim())`. Las direcciones `@anonimo.invalid` no pueden entrar.
- Pedir un código **no crea ficha** en el CRM. Solo `account_consent_set(true)` puede crearla.
- Respuesta idéntica al pedir código exista o no ficha.
- Cookie `sbx_expediente`: `httpOnly`, `secure` en producción, `sameSite=lax`, `path=/`, 30 días. Páginas del expediente con `noindex` y `Cache-Control: no-store`.
- Modo demo (sin Supabase): el expediente enseña una ficha de ejemplo marcada como demo y no escribe nada.
- Paleta y tipos de la Expediente; textos de dinero, plazos y derechos sin bromas; `prefers-reduced-motion` respetado.

## Review Focus

1. Ninguna ruta del expediente lee datos sin pasar por `account_session()` con la cookie: probar con cookie ausente, inventada, revocada y caducada.
2. Un email nunca ve pedidos, customs ni listas de otro email (incluido el mismo email con mayúsculas o espacios, que **sí** es el mismo).
3. Lo que no se debe ver (notas internas de customs, horas, material, rentabilidad, `internal_note`, ids de Stripe) no aparece en `account_overview`.
4. Frenos del código: por email, por IP y total; quinto intento fallido mata el código; un código nuevo invalida el anterior.
5. Borrado: la solicitud aparece en el panel con su plazo y `admin_crm_customer_forget` la cierra y revoca las sesiones.
6. Lectores de pantalla y teclado en acceso, código y confirmación de borrado (axe en las e2e).

---

### Task 1: Esquema y acceso en la base

**Files:** Create `web/supabase/migrations/20261217090000_expediente_cuentas.sql`; Test `web/tests/unit/db/account-login.test.ts`

**Interfaces — Produces:**
- Tablas `account_codes`, `account_sessions`, `privacy_requests` (spec §5.1).
- `account_login_start(p_email text, p_code_hash text, p_link_hash text, p_ip_hash text) returns text` → `'ok' | 'rate_limited' | 'invalid_email'`.
- `account_login_verify(p_email text, p_code_hash text, p_session_hash text, p_agent text) returns text` → `'ok' | 'bad_code' | 'expired'`.
- `account_login_verify_link(p_link_hash text, p_session_hash text, p_agent text) returns text`.
- `account_session(p_session_hash text) returns text` (email o `null`).
- `account_logout(p_session_hash text, p_everywhere boolean) returns void`.

- [ ] Tests (PGlite, `freshDb()`): como `anon` y `authenticated`, `select` en las tres tablas y `execute` de cada función → error de permisos.
- [ ] Test: `start` 3 veces con el mismo email → `'ok'`×3 y la cuarta `'rate_limited'`; 11 con la misma IP y emails distintos → la 11.ª `'rate_limited'`.
- [ ] Test: `start` con `x@anonimo.invalid` → `'invalid_email'`; con `  Ana@Ejemplo.com ` guarda `ana@ejemplo.com`.
- [ ] Test: `verify` con hash malo 5 veces → 4×`'bad_code'` y luego `'expired'`; el bueno después de eso → `'expired'`.
- [ ] Test: dos `start` seguidos → el código del primero ya no vale.
- [ ] Test: `verify` bueno → `account_session(hash)` devuelve el email; `account_logout(hash, false)` → `null`; `account_logout(_, true)` revoca todas las del email.
- [ ] Test: sesión con `expires_at` pasado → `null`.
- [ ] Test: `start` no inserta nada en `customers`.
- [ ] Implementar · `pnpm test tests/unit/db/account-login.test.ts` PASS · commit.

### Task 2: Lectura del expediente

**Files:** Modify la migración de la Task 1; Test `web/tests/unit/db/account-overview.test.ts`

**Interfaces — Produces:**
- `account_overview(p_email text) returns jsonb` con forma `AccountOverview` (Task 4).
- `account_export(p_email text) returns jsonb` (spec §5.4).

- [ ] Test: con un pedido `paid` de `Ana@ejemplo.com` y otro `pending` → `orders` tiene solo el pagado; el email `ana@ejemplo.com` lo ve.
- [ ] Test: el pedido de `otro@ejemplo.com` no aparece.
- [ ] Test: custom con `custom_events` de tipo `nota`, `custom_items` y `lost_reason` → el JSON no contiene esas claves ni sus textos (buscar el texto de la nota en `jsonb::text`).
- [ ] Test: fases de custom traducidas: `briefing` → `'En conversación'`, `senal` → `'Aceptado'`, `perdido` → `'Descartado'`.
- [ ] Test: email sin ficha ni pedidos → `{ customer: null, orders: [], customs: [], waitlist: [], … }`.
- [ ] Test: `account_export` sí contiene notas del cliente (`customer_notes`), etiquetas e historial de `customer_consents`; nunca hashes de sesión.
- [ ] Implementar · tests PASS · commit.

### Task 3: Acciones del cliente y panel

**Files:** Modify la migración; Test `web/tests/unit/db/account-actions.test.ts`

**Interfaces — Produces:**
- `account_waitlist_leave(p_email text, p_drop uuid) returns void`
- `account_consent_set(p_email text, p_granted boolean) returns void`
- `account_profile_save(p_email text, p_name text, p_phone text) returns void`
- `account_forget_request(p_email text) returns uuid`
- `admin_crm_privacy_requests() returns jsonb` (dueño, tienda) · `admin_crm_customer_sessions_revoke(p_id uuid) returns void` (dueño, tienda)
- `admin_crm_customer_forget(p_id uuid)`: **nueva versión** (`create or replace`, misma firma) que además marca `privacy_requests` como `hecha` y revoca sesiones.

- [ ] Test: `waitlist_leave` borra solo la fila de ese email y drop, y deja rastro en `private.audit` con origen `web`.
- [ ] Test: `consent_set(true)` sin ficha → crea ficha y fila en `customer_consents` con `source = 'cuenta'`; `consent_set(false)` → `marketing_consent = false` y otra fila de prueba.
- [ ] Test: `profile_save` con nombre de 121 caracteres → error; con teléfono vacío → `null`; nunca cambia `email`.
- [ ] Test: dos `forget_request` seguidos → la misma solicitud; `due_at` = `requested_at + interval '1 month'`.
- [ ] Test: `admin_crm_customer_forget` como dueño aal2 → solicitud `hecha`, sesiones revocadas, `account_session` → `null`.
- [ ] Test: las dos `admin_*` nuevas pasan la batería de perfiles de `crm-permisos.test.ts` (taller aal2, dueño aal1, staff inactivo, sin staff, anónimo).
- [ ] Implementar · tests PASS · commit.

### Task 4: Dominio y sesión en TypeScript

**Files:** Create `web/src/modules/account/{codes.ts,session.ts,domain.ts,source.ts}`; Test `web/tests/unit/account.test.ts`

**Interfaces — Produces:**
- `newCode(): { code: string; codeHash: string; link: string; linkHash: string }` (código de 6 cifras con `crypto.randomInt`, enlace de 32 bytes en base64url).
- `hashSecret(value: string): string` (HMAC-SHA256 con `ACCOUNT_SECRET`).
- `maskEmail(email: string): string` → `'a***@dominio.com'`.
- `CUSTOM_STAGE_PUBLIC: Record<CustomStage, string>`.
- `type AccountOverview = { customer: { name: string; phone: string | null; since: string } | null; orders: AccountOrder[]; customs: AccountCustom[]; waitlist: { dropId: string; drop: string; since: string }[]; consent: { granted: boolean; at: string | null; source: string | null }; privacyRequest: { status: string; dueAt: string } | null }`.
- `currentAccount(): Promise<{ email: string } | null>` (lee la cookie, `account_session`, `cache()` por petición).
- `SESSION_COOKIE = 'sbx_expediente'`.

- [ ] Tests: `newCode().code` siempre 6 cifras (incluye ceros a la izquierda) en 1000 tiradas; `hashSecret` estable y distinto con otro secreto; `maskEmail('ana@ejemplo.com') === 'a***@ejemplo.com'`; `CUSTOM_STAGE_PUBLIC` cubre todas las fases de `src/modules/crm/domain.ts`.
- [ ] Test: sin `ACCOUNT_SECRET` en producción, `hashSecret` lanza (no hay valor por defecto fuera de demo).
- [ ] Implementar · tests PASS · commit.

### Task 5: Correo del código

**Files:** Create `web/src/modules/mail/account-email.ts`; Test `web/tests/unit/mail.test.ts` (añadir bloque)

**Interfaces — Produces:** `accountCodeEmail(code: string, link: string): { subject: string; html: string; text: string }`.

- [ ] Test: el asunto contiene el código; el texto plano contiene el código y el enlace; el HTML escapa todo; el correo dice que caduca en 10 minutos y que si no lo has pedido lo ignores (sin bromas en esa frase).
- [ ] Implementar · tests PASS · commit.

### Task 6: Acciones de servidor y páginas de acceso

**Files:** Create `web/src/modules/account/actions.ts`, `web/src/app/(tienda)/expediente/{page.tsx,codigo/page.tsx,entrar/page.tsx}`; Test `web/tests/unit/account-actions.test.ts`

**Interfaces — Produces:**
- `requestCode(form: FormData): Promise<void>` → siempre redirige a `/expediente/codigo?e=<masked>`; el envío del correo no bloquea la respuesta.
- `verifyCode(form: FormData): Promise<void>` → `/expediente` o `/expediente/codigo?error=bad|expired`.
- `verifyLink(form: FormData)` (botón de `/expediente/entrar?t=…`).
- `logout(form: FormData)`.

- [ ] Tests con Supabase y Resend falsos: `requestCode` con email inválido y válido redirige igual; con `rate_limited` también (no se nota desde fuera) y no llama a Resend.
- [ ] Test: `verifyCode` bueno pone la cookie con los atributos de Global Constraints.
- [ ] Test: `/expediente/entrar?t=…` por GET **no** verifica (solo pinta el botón).
- [ ] Implementar páginas con las pantallas de la spec §4 · tests PASS · commit.

### Task 7: La ficha y sus acciones

**Files:** Create `web/src/app/(tienda)/expediente/{datos/page.tsx,borrar/page.tsx}`, `web/src/components/expediente/Expediente*.tsx`, `web/src/app/api/expediente/export/route.ts`; Modify `web/src/components/Header.tsx`

- [ ] Test unitario de la ruta de exportación: sin cookie → 401; con cookie → `content-disposition: attachment; filename="soapbrxnd-mis-datos.json"` y `cache-control: no-store`.
- [ ] Test: `borrar` exige teclear `BORRAR`; otra cosa → error accesible y no crea solicitud.
- [ ] Ficha con las cinco secciones y sus estados vacíos (spec §4); enlace «Tu expediente» / «Entrar» en la cabecera.
- [ ] Implementar · tests PASS · commit.

### Task 8: Panel

**Files:** Modify `web/src/app/panel/(dentro)/clientes/[id]/page.tsx`, `web/src/app/panel/(dentro)/page.tsx`; Create `web/src/app/panel/(dentro)/clientes/rgpd/page.tsx`; Modify `web/src/modules/crm/{source.ts,demo.ts}`

- [ ] Test (`crm.test.ts`): la demo incluye una solicitud pendiente y el dominio calcula «días que quedan».
- [ ] Lista de solicitudes con plazo; en Inicio, las de menos de 7 días en «lo urgente»; botón «Cerrar sus sesiones» en la ficha.
- [ ] Implementar · tests PASS · commit.

### Task 9: Legales y verificación

**Files:** Modify `web/src/app/(tienda)/legal/[doc]/…` (privacidad), `web/tests/e2e/expediente.spec.ts` (nuevo)

- [ ] Privacidad: finalidad «tu expediente», cookie de sesión necesaria, conservación de códigos (48 h) y sesiones (30 días), cómo ejercer derechos. Datos del responsable siguen como `[PENDIENTE]`.
- [ ] e2e en modo demo: acceso → código → ficha demo; axe sin violaciones en las tres pantallas; móvil 390 px sin desbordes.
- [ ] `pnpm test && pnpm typecheck && pnpm build && pnpm e2e` → PASS · commit.
