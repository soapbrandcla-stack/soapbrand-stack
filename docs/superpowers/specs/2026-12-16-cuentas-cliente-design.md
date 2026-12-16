# Cuentas de cliente («Tu expediente») · diseño

**Fecha:** 2026-12-16 · **Estado:** propuesta (Fase 2, Bloque 4: diseño antes de código), pendiente del OK del dueño
**Plan:** [`plans/2026-12-16-cuentas-cliente.md`](../plans/2026-12-16-cuentas-cliente.md)
**Se apoya en:** [diseño Expediente](2026-12-15-expediente-design.md), [back-office y CRM](2026-12-15-backoffice-crm-design.md), [panel y CRM](2026-12-16-panel-crm-design.md) (decisiones 1, 2, 8 y 9).

## 1. Objetivo y para quién

**Para quién:** quien ha comprado, ha pedido un custom o se ha apuntado a la lista de espera de un drop. Hoy no tiene dónde ver nada de eso: el pedido solo se ve con el enlace `/pedido?id=<uuid>` del correo, el custom va por correo y la lista de espera no se puede consultar ni abandonar.

**Objetivo:** una sola página, **«Tu expediente»**, donde un email ve todo lo suyo (pedidos, customs, listas de espera, comunicaciones) y ejerce sus derechos de RGPD (acceso, portabilidad, supresión, retirar el consentimiento) sin escribir un correo. Es la misma ficha que el CRM ve por dentro, contada desde fuera: **un cliente = un email**.

**Qué no es:** no es un perfil social, no guarda tarjetas (eso es Stripe), no guarda direcciones (van en cada pedido), no tiene contraseña.

**Lo que habilita después:** misiones diarias (necesitan saber quién es quién), Daniel con estado de pedido (verificación por sesión), llaves nominales y easter eggs digitales canjeables.

## 2. Opciones

| | A. Supabase Auth para clientes | **B. Acceso propio sin contraseña (recomendada)** | C. Sin cuentas: enlace de consulta de un solo uso |
|---|---|---|---|
| Cómo | Código por correo de Supabase (`signInWithOtp`); el cliente es un `auth.users` más | El servidor manda un código de 6 cifras y un enlace por Resend; sesión propia en cookie `httpOnly` revocable; tablas en `public` sin permisos para `anon`/`authenticated` | Cada visita pide email y manda un enlace que enseña la ficha 30 min, sin sesión |
| A favor | Menos código de sesión; MFA y caducidad resueltos | `auth.users` sigue siendo **solo del equipo**: el panel no cambia, «Allow new users to sign up» sigue apagado; una sesión no da ningún permiso en la base (todo pasa por funciones `account_*` solo para `service_role`); el email es la identidad, igual que en el CRM | Mínimo código; nada que robar |
| En contra | Obliga a **abrir el alta pública** en el mismo proyecto que el panel (hoy cerrada a propósito); clientes y equipo en la misma tabla de usuarios; un cliente autenticado es `authenticated`, el mismo rol al que están concedidas las `admin_*` (las protege `staff`, pero se pierde una capa); correos de Supabase con su SMTP y sus límites | Hay que escribir y probar sesión, códigos y frenos (poca cosa: el patrón ya existe en el panel) | Pesado si se vuelve a menudo; no sirve para misiones ni para Daniel; cada consulta es un correo |

**Recomendación: B.** Mantiene la separación más valiosa que ya tiene el proyecto (la base de usuarios de Supabase es del equipo y entra con aal2) y encaja con el CRM: la sesión guarda un **email verificado**, no un id, y la ficha se cruza por `lower(btrim(email))` como ya hacen los triggers. C se queda como modo degradado: si Resend falla, la página de acceso lo dice y ofrece el email de contacto.

## 3. Flujo

1. **Entrar.** `/expediente` sin sesión → formulario con el email. Al enviar: freno (§7), se genera un código de 6 cifras y un enlace con un token de un solo uso (ambos guardados solo como hash, 10 min de vida, 5 intentos) y se manda por Resend. La respuesta es **siempre la misma**, haya o no ficha: «Si ese email es tuyo, te acaba de llegar un código». No se crea ficha en el CRM por pedir un código.
2. **Verificar.** El cliente teclea el código (o pulsa el enlace, que lleva a la misma comprobación en una página con botón «Entrar», para que los escáneres de correo que abren enlaces no gasten el token). Bien → sesión nueva (token aleatorio de 32 bytes en cookie `sbx_expediente`, `httpOnly`, `secure`, `sameSite=lax`, 30 días; en la base solo su hash). Mal → «Código incorrecto. Te quedan n intentos.» Al quinto, el código muere.
3. **Ver.** `/expediente` con sesión → la ficha: pedidos pagados (y en revisión, enviados, entregados, reembolsados) del email, customs, listas de espera y comunicaciones. Si no hay nada: estado vacío, **sin crear ficha**.
4. **Actuar.** Salir de una lista de espera · activar o retirar las comunicaciones (con prueba en `customer_consents`, origen `cuenta`) · cambiar el nombre y el teléfono (solo rellena o corrige la ficha; nunca el email) · descargar mis datos · pedir el borrado · cerrar la sesión aquí o en todos los dispositivos.
5. **Borrar.** «Borrar mis datos» pide confirmación escrita (teclear `BORRAR`) y crea una **solicitud de supresión** con plazo legal (un mes) que aparece en el panel (Clientes → «Solicitudes RGPD») y en Inicio → «lo urgente». El dueño la ejecuta con la función que ya existe (`admin_crm_customer_forget`), que la marca como hecha. Si no hay pedidos sin entregar ni customs abiertos, el panel la marca como «se puede hacer ya». El cliente ve el estado en su expediente hasta que se borra (después, su sesión muere con el resto de datos).
6. **Exportar.** «Descargar mis datos» genera al momento un JSON (portabilidad, art. 20) y una versión legible en HTML imprimible (acceso, art. 15). Ver §5.4 sobre qué entra.

Un email anonimizado (`@anonimo.invalid`) no existe para el acceso: quien se borró y vuelve a entrar con su email ve un expediente vacío.

## 4. Pantallas

Prototipo no necesario: son formularios y listas con las clases `x-` de la tienda. Rutas dentro de `src/app/(tienda)/expediente/`, con `robots: noindex` y `no-store`.

**Cabecera:** a la derecha de la bolsa, enlace `Tu expediente` (con sesión) o `Entrar` (sin sesión), `min-height: 44px`, mismo estilo que `.x-bag`.

**`/expediente` · acceso**
```
EXPEDIENTE · ACCESO                                   (x-mono)
Entrar sin contraseña.                                (h1)
Ya tengo bastantes cosas que odiar como para que encima
tengas que recordar una contraseña.                   (x-lede)
[ Email ________________________ ]  (autocomplete="email")
[ Mándame el código ]   (x-cta)
Usamos tu email solo para enseñarte lo tuyo. Privacidad →   (claro, sin broma)
```
**`/expediente/codigo`**
```
Te hemos mandado un código a a***@dominio.com.
[ _ _ _ _ _ _ ]  (un solo input, inputmode="numeric", autocomplete="one-time-code", maxlength 6)
[ Entrar ]          ¿No llega? Mira en spam o [pide otro] (activo a los 60 s, sin cuenta atrás animada)
```
**`/expediente` · ficha** (secciones en `x-sec`, cada una con `h2` y su estado vacío)
```
EXPEDIENTE Nº <número de ficha o «sin abrir»> · a***@dominio.com          [Salir]
Tu expediente.                                                      (h1)
— 01 Pedidos       Ticket nº 1042 · 12 dic · ENVIADO · 89,00 € (IVA incl.) · seguimiento <enlace>   [Ver ticket]
                   vacío: «Nada comprado. Todavía. Lo que queda está en el Market.»
— 02 Customs       CU-007 · Pieza para un evento · PRESUPUESTO ENVIADO · 240,00 € · señal pendiente
                   (fases traducidas para fuera: Recibido · En conversación · Presupuesto enviado ·
                    Aceptado · En el taller · Entregado · Cerrado · Descartado)
                   vacío: «Ningún encargo. Me ahorras trabajo, gracias.» + enlace a /customs
— 03 Listas de espera   <Pinyon: nombre del drop> · te avisamos al abrir · [Salir de la lista]
— 04 Comunicaciones     Estado: NO / SÍ desde 3 dic (origen: lista de espera).  [Quiero recibirlas] / [Retirar]
                        (texto del consentimiento a la vista, el mismo que se guarda como prueba)
— 05 Tus datos     Nombre, teléfono  [Editar]
                   [Descargar mis datos (JSON)]  [Versión para leer]
                   [Borrar mis datos]   → pantalla de confirmación
                   [Cerrar sesión en todos los dispositivos]
```
Los textos de dinero, plazos, envíos y derechos van **sin bromas**; las bromas van en títulos y estados vacíos y se burlan del trabajo, nunca del cliente.

**Accesibilidad:** foco visible en todo; un `h1` por página; errores con `aria-describedby` y `role="alert"` solo al enviar; el código no se autoenvía ni se parte en 6 cajas (los lectores de pantalla y los gestores de códigos funcionan mejor con una); nada de tiempo límite visible; la confirmación de borrado no depende de color.

## 5. Modelo de datos

Migración nueva `web/supabase/migrations/2026121xxxxxxx_expediente_cuentas.sql` (las existentes no se tocan). Reglas de `EQUIPO.md`: `security definer`, `set search_path = ''`, RLS activado y sin permisos para `anon`/`authenticated`; las funciones `account_*` se conceden **solo a `service_role`** (las llama el servidor tras comprobar la cookie), las `admin_*` a `authenticated` con `private.require_role` y aal2.

### 5.1 Tablas

```
account_codes      id uuid pk, email text (minúsculas), code_hash text, link_hash text unique,
                   expires_at timestamptz, attempts int default 0 check (attempts <= 5),
                   used_at timestamptz, ip_hash text, created_at
                   índice (email, created_at desc)
account_sessions   id uuid pk, email text, token_hash text unique, created_at, last_seen_at,
                   expires_at, revoked_at, agent text check (char_length(agent) <= 120)
                   índice (email) where revoked_at is null
privacy_requests   id uuid pk, customer_id uuid null references customers, email text,
                   kind text check (kind in ('supresion')), status text check
                   (status in ('pendiente', 'hecha', 'rechazada')), requested_at, due_at
                   (= requested_at + 1 mes), done_at, done_by uuid, note text (≤ 500)
```
- `ip_hash` = sha256(IP + secreto del servidor), solo para frenos, se borra a las 48 h (cron existente de reservas o uno nuevo).
- `customer_consents.source` admite el valor `cuenta` (ya es texto libre de hasta 80).

### 5.2 Funciones públicas (solo `service_role`)

| Función | Qué hace |
|---|---|
| `account_login_start(p_email text, p_code_hash text, p_link_hash text, p_ip_hash text) returns text` | `'ok'` o `'rate_limited'`. Freno: 3 códigos por email/hora, 10 por IP/hora, 200 en total/hora. Un código nuevo invalida los anteriores del email. Rechaza `@anonimo.invalid`. |
| `account_login_verify(p_email text, p_code_hash text, p_session_hash text, p_agent text) returns text` | `'ok'`, `'bad_code'` (suma intento) o `'expired'`. Crea la sesión. |
| `account_login_verify_link(p_link_hash text, p_session_hash text, p_agent text) returns text` | Igual, por enlace. |
| `account_session(p_session_hash text) returns text` | El email de una sesión viva (y actualiza `last_seen_at` como mucho una vez por hora), o `null`. |
| `account_logout(p_session_hash text, p_everywhere boolean)` | Revoca una o todas. |
| `account_overview(p_email text) returns jsonb` | `{ customer, orders[], customs[], waitlist[], consent, privacy_request }` con solo lo que el cliente puede ver (§5.3). |
| `account_waitlist_leave(p_email text, p_drop uuid)` | Borra la fila; queda en `private.audit` (origen `web`). |
| `account_consent_set(p_email text, p_granted boolean)` | Usa `private.set_consent` con origen `cuenta` y el texto exacto que se enseña. Sin ficha y `granted = true`: la crea con `touch_customer` (aquí sí hay un acto del cliente). |
| `account_profile_save(p_email text, p_name text, p_phone text)` | Corrige nombre y teléfono (art. 16), con diff al registro. Nunca el email. |
| `account_export(p_email text) returns jsonb` | Ver §5.4. |
| `account_forget_request(p_email text) returns uuid` | Crea la solicitud (una abierta por email como mucho). |

### 5.3 Lo que el cliente ve y lo que no

| Ve | No ve |
|---|---|
| Pedidos: número, fecha, estado, líneas, envío, total, seguimiento | `internal_note`, ids de Stripe, eventos del webhook |
| Customs: número, título, fase traducida, fechas, presupuesto por líneas, señal y pendiente | Notas internas, piezas con horas y material, rentabilidad, `lost_reason` |
| Listas de espera y su consentimiento | — |
| Estado y origen del consentimiento | — |

### 5.4 Exportación (acceso y portabilidad)

Todo lo de la columna «Ve» más: ficha completa (nombre, teléfono, ciudad, preferencias, **etiquetas** y **notas del equipo**), historial de consentimientos, sesiones (fecha y agente, sin hash) y solicitudes RGPD. Las notas y etiquetas son datos personales del cliente y el derecho de acceso las cubre: **regla de casa: se escriben como si el cliente las fuera a leer**, porque puede hacerlo. Pendiente de confirmar con quien revise los textos legales (pregunta abierta 2).

### 5.5 Panel

- `admin_crm_privacy_requests() returns jsonb` (dueño y tienda: ver) y la ejecución sigue en `admin_crm_customer_forget` (dueño), que pasa a marcar la solicitud como `hecha` y a revocar las sesiones del email.
- Ficha de cliente: bloque «Expediente» con última entrada y sesiones abiertas, y botón «Cerrar sus sesiones» (`admin_crm_customer_sessions_revoke`, dueño y tienda).
- Inicio → «lo urgente»: solicitudes de supresión con menos de 7 días de plazo.

## 6. Riesgos

| Tipo | Riesgo | Qué se hace |
|---|---|---|
| Legal | Plazo de un mes para supresión y acceso (art. 12.3 RGPD) | Plazo visible en el panel, aviso en «lo urgente»; exportación inmediata |
| Legal | Borrar datos que hay que conservar (facturas) | `admin_crm_customer_forget` ya conserva importes y fechas; el plazo de conservación lo confirma la gestoría (pregunta abierta 3) |
| Legal | Política de privacidad desactualizada | Añadir la finalidad «acceso a tu expediente», cookie de sesión (necesaria, sin banner) y plazos de conservación de sesiones y códigos |
| Seguridad | Robo de cuenta de correo = robo de expediente | Es el mismo modelo que «he olvidado mi contraseña»; el expediente no permite comprar ni cambiar el email ni ver datos de pago |
| Seguridad | Fuerza bruta del código | 10⁶ combinaciones, 5 intentos, 10 min, un código vivo por email |
| Seguridad | Enumeración de emails | Respuesta idéntica exista o no; el tiempo de respuesta no depende de que haya ficha (el correo se manda siempre en segundo plano) |
| Abuso | Bombardeo de correos a un tercero | Freno por email, IP y total; captcha invisible (Turnstile, ya previsto en la Fase F) si se supera la mitad del freno |
| Abuso | Escáner de correo que «gasta» el enlace | El enlace lleva a una página con botón, no entra solo |
| Coste | Correos de Resend | 1 por acceso; el freno lo acota. Plan de Resend: TODO-MATERIAL |
| Accesibilidad | Códigos y temporizadores | Un input, sin autoenvío, sin cuenta atrás; reenvío a los 60 s anunciado con texto |

## 7. Cómo se mide

- **% de pedidos pagados cuyo email entra al expediente** en 30 días (objetivo inicial: el dueño lo fija tras el primer mes; se mide, no se inventa).
- **Correos de «¿dónde está mi pedido?»**: contar a mano en el buzón de contacto antes y después.
- **Solicitudes RGPD resueltas dentro de plazo: 100 %.**
- **Tasa de éxito del acceso** (códigos pedidos → sesiones creadas) y **códigos fallidos**: si hay muchos fallos, el correo llega tarde o el diseño confunde.
- Todo con conteos agregados en la base; sin analítica de terceros.

## 8. Preguntas abiertas para el dueño

1. **Nombre visible:** ¿«Tu expediente» (recomendado, encaja con la dirección) o «Mi cuenta»?
2. **¿Las notas internas y etiquetas entran en la exportación?** Recomendado sí (es lo que pide el derecho de acceso); que lo confirme quien revise los legales.
3. **Plazo de conservación** de pedidos e importes tras un borrado (facturas): ¿lo confirma la gestoría?
4. **Borrado:** ¿solicitud que ejecuta el dueño (recomendado al principio) o automático cuando no hay nada abierto?
5. **Duración de la sesión:** 30 días (recomendado) o menos.
6. **¿Se permite editar nombre y teléfono** desde fuera o solo pedirlo por correo?
7. **Captcha** en el acceso desde el primer día o solo si hay abuso (recomendado: solo si hay abuso).
