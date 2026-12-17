# SOAPBRXND · tienda (`web/`)

Next.js 16 + Supabase + Stripe. La portada es el **Expediente** (fondo negro, neón rojo, Pinyon Script): Colecciones, Biografía, Diseño gráfico, Archivo, Market y Customs. La **lavandería pixel** sigue entera en `/lavanderia`. Diseño: [`docs/superpowers/specs/2026-12-15-expediente-design.md`](../docs/superpowers/specs/2026-12-15-expediente-design.md).

```bash
cd web
pnpm install
pnpm dev          # http://localhost:3000 — sin .env.local arranca en MODO DEMO
pnpm test         # unitarias + base de datos real en memoria (PGlite)
pnpm build && pnpm e2e   # extremo a extremo, escritorio y móvil
```

## Cómo está hecho

| Pieza | Dónde |
|---|---|
| Catálogo: **drop → arte → producto (arte × soporte) → variantes** | `src/modules/catalog/domain.ts` |
| Fases de drop por fecha (anunciado, con llave, abierto, agotado, archivo) | `dropPhase` |
| Fuente de datos: Supabase o semilla (modo demo) | `src/modules/catalog/source.ts` |
| Semilla de ejemplo | `src/data/seed.ts` → `pnpm seed:sql` → `supabase/seed.sql` |
| Base de datos, reservas y pagos | `supabase/migrations/20261115120000_tienda.sql` |
| Bolsa en cookie (`sbx_bolsa`, solo ids y cantidades) | `src/modules/checkout/cart.ts` |
| Stripe Checkout + webhook | `src/modules/payments/` y `src/app/api/stripe/webhook` |
| Mockups de pixel (silueta del soporte rellena con el arte): solo en la lavandería | `src/modules/catalog/mockup.ts` |
| Foto real de cada pieza o hueco «Foto pendiente» (tienda y panel) | `product_images` + `src/components/FotoPendiente.tsx` |
| Correos de pedido (Resend) | `src/modules/mail/` |
| Diseño de la tienda (pared de azulejo, barra, etiqueta cosida, ticket) | `src/app/globals.css`, clases `tk-` |
| Expediente (portada y secciones) | `src/app/page.tsx`, `src/components/expediente/`, textos en `src/data/expediente.ts` y `src/data/colecciones.ts`, Market y Archivo en `src/modules/catalog/market.ts`, customs en `src/modules/customs/` (correo por Resend a `ORDER_NOTIFY_EMAIL`) |
| **Panel interno y CRM** (`/panel`): acceso con código y segundo factor, clientes (un email = una ficha) y tablero de customs | `src/app/panel/`, `src/modules/crm/` (reglas puras en `domain.ts`), `src/modules/panel/` (acceso y roles), `supabase/migrations/20261216090000_panel_crm.sql`. Diseño: [`docs/superpowers/specs/2026-12-16-panel-crm-design.md`](../docs/superpowers/specs/2026-12-16-panel-crm-design.md). Sin Supabase entra en modo demo con datos de ejemplo |
| Lavandería (`/lavanderia`) | `src/room/` (módulos TypeScript: `core` dibujo isométrico, `scene` sala y muebles, `chars` personajes, `art` prendas y patrones, `logic` reglas puras con pruebas, `main` motor y paneles), montada por `src/components/Room.tsx`; datos en `GET /api/room`, bolsa en `POST /api/bolsa`. Guía: [`docs/LAVANDERIA.md`](../docs/LAVANDERIA.md) |

**Reglas que no se rompen**

- Precio, stock y total los calcula **la base** (`checkout_create`); el navegador solo manda ids y cantidades.
- Al empezar el pago se **reservan** las unidades 45 min; la sesión de Stripe caduca 10 min antes, así que quien paga a tiempo siempre tiene su pieza. Disponible = stock − reservas vivas. Dos compras de la última unidad se ponen en fila (`for update`).
- Si el cliente vuelve de Stripe sin pagar y empieza otro pago, su pedido anterior se libera (cookie `sbx_pedido`) para que su propia reserva no le diga «agotado».
- Tarjeta, Link y **PayPal** (Apple Pay y Google Pay entran como tarjeta): todos confirman al momento; nada de pagos diferidos como SEPA. PayPal se activa en *Stripe → Settings → Payment methods*. Bizum no se ofrece: Stripe pide que el NIF salga en la web y se ha decidido no publicarlo.
- El pedido solo pasa a pagado con el **webhook firmado** de Stripe. Cada evento se procesa una vez (`stripe_events`).
- Si el importe no cuadra, o el pago llega cuando ya no hay stock, el pedido queda en `needs_attention` para revisarlo y reembolsar.
- Como mucho **3 pagos a medias por email**: frena a quien quiera acaparar stock sin pagar.
- `anon` solo lee el catálogo publicado; pedidos, reservas y funciones de pago son solo de `service_role`.
- **Llaves de drop**: los códigos los genera el servidor y la base solo guarda su HMAC con `DROP_KEY_SECRET` (que la base no tiene); se ven una vez, al generar el lote, y nunca van al registro ni a la URL. El canje es del servidor (`drop_key_redeem`, con freno de 10 fallos por hora por sesión y por red, **sin tope global**) y deja un permiso en una cookie httpOnly; `checkout_create` no vende una pieza de un drop «con llave» sin un permiso vigente de ese drop.
- **Frenos sin IPs**: la base nunca ve una IP; solo huellas HMAC con `RATE_LIMIT_SECRET` (IPv4, o el /64 de una IPv6). Se borran a las 24 h.
- **Lista de espera con doble opt-in**: casilla sin marcar por defecto; la petición queda «pendiente de confirmar» 48 h y solo entra en la lista (y deja la prueba en el CRM: «lista de espera», «avisarte de este drop», texto literal) al pulsar el botón del enlace del correo. Lo pendiente no cuenta ni se exporta. Cada correo lleva baja con un clic. Exportarla solo da quien confirmó y queda en el registro. El aviso a la lista **no se envía**: es un borrador.

Reutilizado de L'Atelier (`adhara-web`): dinero en céntimos, bolsa en cookie, zonas de envío por código postal, recálculo y bloqueo en la base, idempotencia por `request_id`. Distinto: catálogo centrado en el arte, un almacén con reservas en vez de movimientos, drops con fases y Stripe en vez de Redsys.

## Ponerla en marcha de verdad

1. **Supabase:** crea un proyecto (región UE). En SQL Editor ejecuta `supabase/migrations/20261115120000_tienda.sql` y luego `supabase/seed.sql` (o tu catálogo real). Copia URL, `anon key` y `service_role key` a `.env.local` y a Vercel.
2. **Stripe:** crea las claves (primero en modo test). En *Developers → Webhooks* añade `https://TU-DOMINIO/api/stripe/webhook` con los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` y `checkout.session.expired`. Copia el *signing secret* a `STRIPE_WEBHOOK_SECRET`.
   En local: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.
3. **Vercel:** proyecto con *Root Directory* = `web`, variables de `.env.example` y `CRON_SECRET`. El cron diario (`vercel.json`) marca como caducados los pedidos sin pagar; las reservas ya dejan de contar solas al vencer, y Stripe avisa de cada sesión caducada.
4. **Correos (Resend):** verifica tu dominio en Resend y pon `RESEND_API_KEY` y `EMAIL_FROM`. Al confirmarse un pago se manda la confirmación al cliente y, si pones `ORDER_NOTIFY_EMAIL`, un aviso a la tienda (con «REVISAR» en el asunto si el pedido necesita atención). Sin esas variables no se envía nada. «Avísame» también los necesita: manda el correo para confirmar la lista de espera, y sin él no se puede apuntar a nadie (la tienda lo dice).
5. **Secretos de llaves y lista de espera** (solo servidor, nunca `NEXT_PUBLIC_`, de 32 caracteres o más; genera cada uno con `openssl rand -hex 32` y ponlo en `.env.local` y en Vercel). Sin ellos, generar y canjear llaves y apuntarse a la lista se niegan con un mensaje claro (en modo demo no hace falta ninguno: no se guarda nada).
   - `RATE_LIMIT_SECRET`: huellas de red, sesión y email para los frenos.
   - `DROP_KEY_SECRET`: huella de cada código de llave. Si cambia, las llaves ya repartidas dejan de valer.
   - `WAITLIST_SECRET`: firma de los enlaces de baja. Si cambia, los enlaces de baja de los correos ya enviados dejan de valer (queda «Quitar de la lista de espera» en el panel).
6. **Purga diaria** (`public.drops_purge()`, solo `service_role`): borra lo pendiente de confirmar caducado (48 h), los intentos de los frenos (24 h), los permisos de llave caducados y las listas de espera de drops archivados hace más de 6 meses (plazo propuesto: confírmalo y cámbialo en la función y en la política de privacidad si hace falta). Programarla es parte de la puesta en marcha; con pg_cron en Supabase (*Database → Extensions → pg_cron*), en SQL Editor:
   ```sql
   select cron.schedule('drops-purge', '23 4 * * *', 'select public.drops_purge()');
   ```
   Comprueba que corre en *Database → Cron Jobs*. Mientras no esté programada, los intentos y lo pendiente se borran igual al llegar uno nuevo, pero las listas de drops archivados no.
7. **Fotos reales:** la migración `20261216130000_panel_market.sql` crea el bucket público `productos` de Storage (4 MB, solo WebP; nadie lo lista con la clave pública; suben, listan y borran dueño y tienda con aal2). Las fotos se suben desde el panel, en la ficha de cada pieza (`/panel/market/<slug>`), en JPEG, PNG, WebP o AVIF de hasta 4 MB y con texto alternativo obligatorio; el servidor las recodifica con sharp (WebP, lado largo ≤ 2400 px, sin EXIF ni GPS) antes de guardarlas. La primera es la portada. La tienda las sirve con `next/image`, que solo admite el bucket del proyecto (`images.remotePatterns` sale de `NEXT_PUBLIC_SUPABASE_URL`, así que esa variable tiene que estar al hacer el build). La tienda (portada, Market, Archivo, colecciones, ficha y bolsa) enseña la foto real o, sin fotos, el hueco «Foto pendiente». El mockup de pixel solo se usa en la lavandería.
8. **Prueba completa en modo test:** compra con la tarjeta `4242 4242 4242 4242`, comprueba que el pedido pasa a `paid` y que baja el stock.
9. **Panel (`/panel`):** ejecuta `supabase/migrations/20261216090000_panel_crm.sql` después de la de la tienda (y luego `20261216120000_panel_pedidos.sql`, `20261216130000_panel_market.sql` y `20261216140000_panel_drops.sql`) y sigue «Puesta en marcha» del [diseño del panel](../docs/superpowers/specs/2026-12-16-panel-crm-design.md) (correo con código, TOTP, usuarios del equipo). La sesión de 12 h **solo existe si se configura** en *Supabase → Auth → Sessions → Time-box*; el código no la impone.

## Riesgos conocidos

- **Acaparar stock sin pagar:** está limitado a 3 pagos a medias por email, pero un bot con muchos emails aún puede reservar piezas 45 min. Antes de un drop con mucha demanda: captcha en el checkout (fase D).
- **Panel a medias:** el CRM (clientes y customs), los pedidos, el Market (piezas, stock, fotos y margen), colecciones y drops (fases, llaves, lista de espera) y las ventas del Inicio ya están en `/panel`; taller, finanzas (el margen medio sale «Pendiente de Finanzas»), contenido y ajustes aún no. Los pedidos que necesitan revisión llegan además por correo a `ORDER_NOTIFY_EMAIL` y quedan en los logs de Vercel («stripe: pedido a revisar»).
- **Sin fotos reales** la tienda enseña «Foto pendiente» (`TODO-MATERIAL`): hay que subirlas desde el panel antes de vender.
- **Formulario de customs:** guarda en el CRM con freno en la base (3 solicitudes por email en 24 h y 20 por hora en total, con aviso claro). Un bot puede agotar el cupo de la hora y dejar fuera solicitudes legítimas durante esa hora; si pasa, captcha (fase D).
- **Derecho de supresión fuera de la base:** «Borrar datos» en el panel anonimiza cliente, pedidos, lista de espera, customs y registro de cambios, pero **no** llega a Stripe ni a Resend. Procedimiento a mano tras borrar en el panel: Stripe → *Customers* y *Payments*, buscar por el email y borrar el cliente (los pagos se quedan por obligación fiscal); Resend → *Emails*, buscar por el email (los registros caducan solos según el plan). Los logs de Vercel caducan solos.
- **Plazos de conservación sin purga automática:** la política de privacidad dice que las solicitudes de custom que no acaban en encargo se borran a los 12 meses; todavía no hay tarea que lo haga. Hasta que exista, hay que revisarlo a mano (o usar «Borrar datos»).
- **Exportar datos de un cliente** (derecho de acceso y portabilidad) no está en el panel: de momento, consulta en Supabase.
- **Consentimiento de correos:** solo se activa con prueba (fecha, origen y texto). «Avísame» en `/drops/[slug]` pide casilla explícita y sin marcar y solo da consentimiento para avisar de ese drop (no para otras comunicaciones).
- **Llaves de drop:** sin tope global, un bot no deja fuera a nadie, pero el freno por red (10 fallos por hora) castiga a quien comparte salida a internet (datos móviles con CGNAT, universidades): 10 fallos de cualquiera en esa red bloquean a todos una hora. Con 50 bits por código se podría subir; se deja en 10 hasta ver datos reales.
- **Datos del responsable sin rellenar:** la política de privacidad y el aviso de `/customs` llevan `[PENDIENTE]` donde van titular, NIF y domicilio. Rellenarlos antes de abrir el formulario al público.
- **Colores del panel** (verde `#7fd1a8`, ámbar `#f2b84b`, gris `#9a968f`) pendientes del OK del dueño; viven solo en las variables del principio de `src/app/panel/panel.css`.

## Pendiente (siguientes fases)

Panel: taller, finanzas, contenido y ajustes (alta de equipo y roles; hoy solo por SQL) · purga automática por plazos y exportar datos de un cliente · email de envío con seguimiento · envío real del aviso a la lista de espera (la baja ya existe) · guía de tallas · textos legales revisados · Daniel con IA.
