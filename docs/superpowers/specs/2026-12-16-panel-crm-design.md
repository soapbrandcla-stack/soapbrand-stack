# Panel interno y CRM · diseño de código (primer bloque)

**Fecha:** 2026-12-16 · **Estado:** propuesta en PR borrador, pendiente de revisión del dueño
**Fuente:** canvas «SOAPBRXND · Back-office y CRM» (cierre de diseño del 15/12/2026, 16 pantallas y 4 notas).
El chat «CRM y panel» del proyecto *web soap* no era accesible desde la sesión que escribió esto; todo sale del canvas y del repo. Lo que el canvas no dice está marcado como **supuesto**.

## Qué entra en este bloque

El canvas agrupa el panel en tres bloques: *Operación* (pedidos, market, colecciones), *CRM* (customs y clientes) y *Control* (taller, finanzas, contenido, ajustes). Este PR hace **el CRM completo y el esqueleto común**:

| Pantalla del canvas | Ruta | Estado |
|---|---|---|
| 00 · Acceso | `/panel/acceso` | Hecho: email → código del correo → código de la app (TOTP). Alta del factor la primera vez. |
| Componente · Menú | `src/components/panel/PanelNav.tsx` | Hecho, con las secciones por rol; las que faltan salen como «pronto». |
| 01 · Inicio | `/panel` | Parcial: saludo, por preparar, customs abiertos, lo urgente (con pedidos a revisar), últimos pedidos, clientes. Ventas/margen esperan a Finanzas. |
| 07 · Customs · embudo | `/panel/customs` | Hecho: tablero por fases, filtro por tipo de cliente, vista lista, KPIs (en juego, cierre, ticket medio, plazo), perdidos del trimestre. |
| 08 · Custom | `/panel/customs/[id]` | Hecho: fases, briefing, piezas con horas y material, conversación, presupuesto por líneas, señal y pendiente, rentabilidad real, mover/perder. |
| — | `/panel/customs/nuevo` | Hecho. |
| 09 · Clientes | `/panel/clientes` | Hecho: segmentos (repiten, VIP, customs, solo lista de espera, dormidos 6 m), búsqueda, KPIs. |
| 10 · Cliente | `/panel/clientes/[id]` | Hecho: historial unificado (pedidos, customs, lista de espera, notas), preferencias, consentimientos, notas, editar, borrar datos. |
| — | `/panel/clientes/nuevo` | Hecho. |
| 02 · Pedidos | `/panel/pedidos` | Hecho (Fase 2): pestañas por estado con conteo, búsqueda, tabla (tarjetas en móvil), selección múltiple, «Marcar como enviados», KPIs. |
| — | `/panel/pedidos/exportar` | Hecho: CSV (dueño y tienda), auditado. |
| — | `/panel/pedidos/etiquetas?ids=…` | Hecho: página de impresión (`@media print`). |
| 03 · Pedido | `/panel/pedidos/[numero]` | Hecho: estado, «cobrado sin stock», piezas, historial, nota interna, cliente, envío y seguimiento, pago, reembolso con confirmación. |
| 04 · Market y stock | `/panel/market` | Hecho (Fase 2): KPIs reales, pestañas En el Market / Agotadas (Archivo) / Borradores / Todas, filtro por colección, tabla (tarjetas en móvil) con tirada, stock por talla, precio, margen y estado, «Ajustar stock» (`?ajustar=1`). |
| 05 · Pieza | `/panel/market/[slug]`, `/panel/market/nueva` | Hecho: fotos reales (subir, Mover antes/después, quitar), ficha, variantes con reservas vivas y vendidas, ajuste y movimientos de stock, coste y margen, vista previa de la tarjeta del Market, visibilidad. |
| — | `/panel/<cualquier otra>` | 404 propia del panel (`[...resto]`) y `error.tsx` propios. |
| 06, 11–14 | — | Siguientes bloques (ver abajo). |

Además: el formulario público `/customs` **guarda la solicitud en el CRM** (fase «Solicitud» del tablero) y sigue mandando el correo; basta con que una de las dos cosas funcione.

## Decisiones

1. **Un cliente = un email** (nota del canvas). Tabla `customers` con email en minúsculas y único. Se rellena sola: un trigger en `orders` y otro en `waitlist`, más el formulario de customs. Las fichas salen de pedidos **pagados** (o a revisar, enviados, entregados), no de checkouts a medias. Emails comparados con `lower(btrim())`. Nunca se pisa un dato ya puesto, tampoco al «Añadir cliente» con un email que ya existe (solo se rellenan huecos y se suman etiquetas y preferencias). El consentimiento de correos solo se activa con **prueba** (fecha, origen y texto, tabla `customer_consents`); la lista de espera no lo da salvo casilla explícita (`waitlist.marketing_consent`). Retirarlo es una acción del panel (`admin_crm_customer_consent_withdraw`, con la vía: correo, teléfono, en persona u otro) que también queda en el registro.
2. **Toda escritura por funciones `admin_*`** (nota del canvas y Fase D de `EQUIPO.md`). Las tablas del CRM no tienen permisos para `anon` ni `authenticated`; las funciones son `security definer`, comprueban rol con `private.require_role()` y exigen sesión **aal2** (segundo factor). El navegador nunca ve la clave de servicio: el panel usa la sesión del usuario (`@supabase/ssr`).
3. **Roles** (nota y pantalla 14): dueño, tienda, taller, con el reparto del diseño general: Dueño todo; Tienda pedidos, market, drops, clientes, customs y contenido; Taller solo Taller y ver pedidos (`src/modules/panel/roles.ts`, con test). CRM = dueño y tienda. Borrar datos personales = solo dueño. Tabla `staff`, enlazada a `auth.users`; altas y cambios de rol, de momento por SQL (quedan en el registro). Un test recorre todas las funciones `admin_*` con cada perfil (taller aal2, dueño sin segundo factor, staff inactivo, usuario sin staff y anónimo).
4. **Fases de un custom**: `solicitud → briefing → presupuesto → senal → produccion → entregado → cobrado`, más `perdido` (con motivo) desde cualquier fase abierta. Sin presupuesto no se pasa a señal, y desde señal el presupuesto no puede quedar vacío ni a cero (`quote_required`); un total negativo es `invalid_quote`; desde entregado ya no se toca. Cobrado es final (ficha en solo lectura). Perdido solo se reabre como solicitud. **Pasar a «señal» equivale a señal cobrada** (`deposit_paid_at`): no hay todavía registro de pagos ni tabla `custom_payments`; eso llega con el enlace de pago de la señal (segunda vuelta del CRM). Las piezas conservan su id al guardar. La regla está en SQL (`admin_crm_custom_move`) y en TS (`canMove`); un test recorre todas las combinaciones y comprueba que dicen lo mismo.
5. **Tablero de 5 columnas** como el canvas: Solicitud (incluye briefing), Presupuesto enviado, Aceptado · señal, En producción, Entregado (incluye cobrado).
6. **Segmentos calculados en TypeScript** (`segmentsOf`) a partir de hechos que da la base, para que la regla viva en un solo sitio. VIP = 300 € gastados o etiqueta «VIP» (**supuesto**: el canvas no da umbral).
7. **Rentabilidad real** (nota del canvas): precio − materiales − horas de taller × tarifa (12 €/h, de la pantalla de Finanzas; tabla `settings`). Comisión de pasarela y envío entran cuando exista Finanzas. **Supuesto:** el margen previsto usa las horas previstas, o las reales si ya se pasaron.
8. **Derecho de supresión** (pantalla 10): se anonimizan cliente, pedidos (nombre, email, teléfono, dirección salvo código postal) y lista de espera; se borran las notas; en los customs se borran título, briefing, conversación, conceptos del presupuesto y nombres de piezas; se retira el consentimiento y se limpia el registro de cambios de esa ficha. Se conservan los importes para las facturas. Una ficha borrada no admite más escrituras (`customer_anonymized`); sus customs solo pueden cerrarse. Stripe y Resend quedan fuera: procedimiento a mano en el README.
9. **Registro de cambios** en `private.audit` (quién, qué, cuándo y desde dónde: `panel`, `web` o `trigger`) para las escrituras del panel, el formulario público, los triggers de pedidos y lista de espera y los cambios en `staff`. El detalle guarda «antes/después» de cada campo; los textos largos (más de 80 caracteres) solo como «cambiado».
10. **Marco propio** (corregido tras la revisión del PR): las páginas de la tienda viven en el grupo de rutas `src/app/(tienda)/`, cuyo `layout.tsx` pone el aviso de demo, la cabecera, `<main className="tk-main">` y el pie (`StoreFrame`). El layout raíz solo lleva `<html><body>`, fuentes y metadatos comunes, así que el panel (`src/app/panel/`) ni ejecuta ni envía la cabecera ni el pie de la tienda. Las URLs públicas no cambian. La 404 general pone el marco de la tienda; dentro del panel hay una 404 propia. `robots.txt`, la metaetiqueta y la cabecera `X-Robots-Tag` (también en modo demo) lo excluyen. `proxy.ts` solo corre en `/panel`: refresca la sesión y pone la CSP del panel.
11. **Modo demo**: sin Supabase, el panel entra como «Albert · Dueño» con los datos de ejemplo del canvas, un aviso fijo y ninguna escritura. Con Supabase configurado, siempre pide acceso.
12. **Colores**: verde estado `#7fd1a8`, ámbar aviso `#f2b84b` y gris de texto secundario `#9a968f` solo en el panel, como propone el canvas (**pendientes de tu OK**), definidos una sola vez como variables al principio de `src/app/panel/panel.css`. Neón para urgente y acción principal. El panel es **móvil primero**: barra con botón «Menú», lateral fijo desde 900 px, «Saltar al contenido».
13. **Formulario público `/customs`**: tipos de una lista cerrada, tamaños máximos en el servidor y en SQL, honeypot y freno en la base (3 por email en 24 h, 20 por hora en total). Aviso de privacidad (art. 13 RGPD) junto al formulario y política de privacidad que cubre el CRM; los datos del responsable que faltan van como `[PENDIENTE]`.
14. **Sesión y cabeceras**: cookies de sesión `httpOnly`, `secure` en producción y `sameSite=lax`; ningún cliente de Supabase en el navegador. `/panel` lleva CSP con nonce por petición (`src/modules/panel/csp.ts`), `noindex` y `no-store`. El alta del TOTP es una acción POST y solo después de comprobar que el usuario es del equipo.
15. **Preferencias**: pares clave/valor editables en «Editar datos»; como mucho 20 claves, 40 caracteres por clave y 200 por valor, comprobado en el formulario y en la base.

## Pedidos (02–03)

Migración `20261216120000_panel_pedidos.sql`. Decisiones y supuestos:

1. **Estados**: nuevo `preparing`. Camino `paid → preparing → shipped → delivered`; `needs_attention → preparing`; `refunded` **solo** por un reembolso total. Pasar a enviado exige nº de seguimiento. Regla en SQL (`private.order_move_error`, usada por `admin_order_set_status`) y en TS (`canMoveOrder`); un test recorre todas las combinaciones y comprueba que dicen lo mismo. Etiquetas: pagado, preparando, enviado, entregado, a revisar, reembolsado. `pending`/`expired`/`cancelled` solo en la pestaña «Sin pagar».
2. **Historial** en `order_events` desde ahora (estado, envío, nota, reembolso, revisar), escrito por las funciones del panel y del webhook; «creado» y «pagado» se deducen al leer de `created_at`/`paid_at`, también para pedidos antiguos.
3. **Roles**: leen dueño, tienda y taller (`admin_orders`, `admin_order`); escriben dueño y tienda; `admin_order_refund_record` solo dueño; la tienda **pide** el reembolso (`admin_order_refund_request`). Exportar CSV e imprimir etiquetas (`admin_orders_export`) solo dueño y tienda, y queda en `private.audit` (`orders_export`, con el propósito, cuántos y qué números de pedido). El CSV sale de los pedidos marcados o, sin marcar, de la lista filtrada; las etiquetas sin marcar nada solo de los pagados y en preparación (minimización).
4. **«Marcar como enviados»** en bloque: todos deben estar en «preparando» y tener nº de seguimiento ya guardado; si uno falla, no se mueve ninguno (el error dice qué pedido). **Supuesto:** el seguimiento se apunta antes en la ficha de cada pedido.
5. **Reembolsos**: acción del dueño que comprueba que la clave empieza por `sk_test_` (si no, error claro y no se llama a Stripe), llama a `stripe.refunds.create({ payment_intent, amount }, { idempotencyKey: 'refund-<pedido>-<importe>-<n>' })` y apunta lo que conteste Stripe con `admin_order_refund_record`: solo `succeeded` cuenta como reembolsado (idempotente por id de reembolso, tabla `order_refunds`); `pending`/`requires_action` (habitual en PayPal) queda «en curso» (`orders.refund_pending_id` + evento, sin tocar estado, importes ni stock, y sin dejar pedir otro) hasta que el webhook lo confirme; `failed`/`canceled` deja un evento «revisar» y el pedido como estaba. La confirmación lleva el importe que se vio: si ha cambiado entretanto, no se devuelve nada. Devuelve lo que queda por devolver (sin reembolsos parciales desde el panel; sí se registran los parciales que lleguen de Stripe). Confirmación sin JS con `?reembolsar=1`.
6. **Stock al reembolsar**: vuelve al Market **solo** si el reembolso es total, el pedido no ha salido y **consta que ese pedido descontó la pieza**: `orders.stock_taken`, que apunta `checkout_confirm_paid` (redefinida en esta migración solo para eso) y se pone a `false` al devolverla. Nunca se deduce del estado: un «cobrado sin stock» que luego pasa a «preparando» no descontó nada y devolverla vendería dos veces una pieza única. Sin constancia (pedidos antiguos no pagados, `null`) no se toca y queda un evento «revisar». Enviados/entregados y parciales tampoco tocan stock. En la ficha, «Pasar a «Preparando»» deja de ser el botón principal de un «cobrado sin stock» y el aviso dice que solo se haga si hay otra pieza.
7. **Webhook**: `refund.created`/`refund.updated`/`refund.failed` y `charge.refunded` (si trae la lista de reembolsos) van a `orders_refund_from_stripe` (solo `service_role`) con el estado de cada reembolso, idempotente por evento y por reembolso; un reembolso del panel que llega luego por el webhook no cuenta dos veces. `succeeded` se apunta; `pending`/`requires_action`, «en curso»; `failed`/`canceled`, evento «revisar» sin tocar el pedido (también si ya estaba apuntado: no se deshace, se avisa). Si el pago aún no está en ningún pedido pagado (Stripe no garantiza el orden), el evento **no** se guarda en `stripe_events`, la ruta contesta 500 y deja un aviso en los logs con solo el id y el tipo del evento: Stripe lo reintenta. Un reembolso que no cuadra (pedido ya reembolsado o más de lo cobrado) queda como evento «revisar» y aviso en los logs. Hay que suscribir esos eventos en el endpoint de Stripe. Los correos del webhook solo salen con eventos `checkout.session.*`.
8. **Pago**: método, comisión y neto no se guardan todavía. Sin dato, la ficha dice «Stripe Checkout» y «Pendiente» (comisión y neto llegan con Finanzas). «Ver en Stripe» enlaza al panel **de prueba** solo con `payment_intent`.
9. **Fotos de pieza**: la primera de `product_images` (por `position`); si no hay, hueco «Foto pendiente» (desde Market y Pieza). Nunca el mockup. La CSP del panel admite imágenes del origen HTTPS de Supabase.
10. **CRM**: «preparando» cuenta como compra y lo reembolsado no suma al gastado (`private.customer_facts`). El trigger que crea fichas (`private.customers_from_order`) conoce «preparando», así que preparar y enviar no vuelve a tocar la ficha. Al borrar datos de un cliente, un trigger quita la nota interna, el nº de seguimiento (también del historial), el texto libre del historial del pedido y los valores del registro de ese pedido.
11. **CSV**: punto y coma, UTF-8 con BOM, importes en euros con coma, celdas que empiezan por `= + - @` (o tabulador/retorno) prefijadas con `'`.
12. **Modo demo**: pedidos #1038–#1045 del canvas (`src/modules/orders/demo.ts`); lo que el canvas no da va como `TODO-MATERIAL`; donde ponía Bizum, el método queda sin dato.

## Market y Pieza (04–05)

Migración `20261216130000_panel_market.sql`. Reglas en `src/modules/market/domain.ts` (estado, pestañas, KPIs) y `src/modules/finance/margin.ts` (margen); los tests comprueban que SQL y TS dan lo mismo.

### Decisiones

1. **Estado de pieza** (`products.status`): `draft | published | hidden`. Lo que ya estaba a la venta nace `published`; lo nuevo del panel, `draft`. La tienda pública solo ve lo publicado: políticas `products_public_read`, `variants_public_read`, `product_images_public_read`, la vista `catalog_variants` y `checkout_create` (redefinida con un solo cambio: una pieza no publicada da `unavailable_variant`). Despublicar = `hidden`.
2. **Tirada** (`edition`): `unica | limitada | numerada`, con `edition_size` (única fuerza 1). Regla: stock de todas las tallas + vendidas ≤ unidades de la edición (`edition_exceeded`). **Supuesto:** las unidades se cuentan sumando tallas.
3. **Agotado → Archivo** sigue siendo la regla de Fase 1 (`src/modules/catalog/market.ts`): no hay estado «agotada» guardado; una pieza publicada sin nada disponible sale del Market y pasa al Archivo. Un test pone el stock a 0 desde `admin_stock_adjust` y comprueba que `archiveItems` la sella como «VENDIDA».
4. **Pestañas**: «En el Market» = publicada, activa, drop abierto y algo disponible (incluye «Última unidad»); «Agotadas (Archivo)» = publicada sin disponible; «Borradores» incluye las despublicadas; las publicadas de un drop aún sin abrir solo salen en «Todas».
5. **KPIs** (`private.market_kpis` = `marketKpis()`): piezas y unidades disponibles en el Market; valor a precio de venta (IVA incluido) de lo disponible; coste inmovilizado = disponible × (materiales + horas × tarifa), sin packaging, solo de piezas con coste (si ninguna tiene, «—»); piezas con alguna talla en su última unidad.
6. **Stock**: `admin_stock_adjust` suma/resta o deja en un valor, con motivo obligatorio (3–200), nunca por debajo de las reservas vivas (`below_reserved`), y queda en `stock_movements` y en `private.audit` (`stock_adjust`, antes/después). Las ventas y reembolsos no se duplican aquí: están en cada pedido.
7. **Margen** (`margin.ts`, céntimos, sin E/S): base = round(precio / 1,21); comisión ≈ 1,5 % del precio + 0,25 € (`PAYMENT_FEE_BP`, `PAYMENT_FEE_FIXED_CENTS`; es la tarifa de Stripe para tarjetas del EEE: con PayPal o tarjetas de fuera el margen real es algo menor, y Finanzas debe usar la comisión real de cada cobro); horas × `settings.workshop_rate_cents` (1200); beneficio = base − materiales − horas − comisión − packaging; margen % sobre la base. Se usa el precio más bajo de las tallas activas. Sin coste: «Sin coste».
8. **Ficha**: el slug se puede cambiar solo en borrador (`slug_locked`); el soporte, solo sin tallas (`support_locked`); SKU único en mayúsculas; precio > 0. Publicar exige tirada y al menos una talla activa (`publish_incomplete`) y stock en alguna talla activa (`publish_no_stock`; si no, la tienda la pondría en el Archivo sellada «VENDIDA» sin haber vendido nada), no fotos. Excepción: una pieza que se agotó vendiendo sí se puede volver a publicar (en el Archivo es verdad). Mismas reglas en `admin_product_publish` y `publishBlocker()`, y la ficha avisa de lo que falta. Una pieza publicada no tiene borrador aparte: «Publicar cambios» guarda y sigue publicada; para esconderla, «Despublicar».
9. **Fotos reales** (decisión del dueño): `product_images` en el bucket público `productos` de Storage. Subida por acción de servidor con la sesión del usuario (las políticas del bucket dejan escribir a dueño y tienda activos con aal2, `private.can_manage_catalog()`), comprobando los bytes (JPEG, PNG, WebP, AVIF), **≤ 4 MB** (el cuerpo de una función de Vercel no pasa de 4,5 MB; `serverActions.bodySizeLimit = '4.5mb'`, que vale para todas las acciones), texto alternativo obligatorio, máximo 12. **El servidor recodifica cada foto con sharp** antes de subirla: la abre de verdad (lo que no es imagen no pasa; lo pegado detrás se pierde), la gira según su EXIF, **quita todos los metadatos** (GPS, cámara, autor: RGPD, minimización), limita a 60 MP de entrada y guarda **WebP con el lado largo ≤ 2400 px**; ancho y alto reales quedan en `product_images.width/height`. Ruta `<uuid de la pieza>/<uuid>.webp` (la base y la política de Storage no aceptan otra). La primera es la portada; se ordenan con «Mover antes»/«Mover después» (sin arrastre) y la ficha vuelve a `#fotos`.
   - **Bucket**: público para descargar por la URL de cada foto, **sin política de lectura para anon** (con ella cualquiera listaría el bucket con la clave pública y vería fotos de borradores y drops sin anunciar). Listar, subir y borrar: dueño y tienda con aal2. Sin política de cambio (nadie sobrescribe una foto subida). 4 MB, solo `image/webp`.
   - **En la tienda y el panel** (portada, `/market`, `/archivo`, colecciones, `/p/[slug]`, `/bolsa`, lista y ficha del Market, pedidos) la foto sale con `next/image` (`FotoReal`: ancho y alto reales, `sizes` por sitio, diferida salvo la portada de la ficha) en una caja **4:5 fija** (la misma que el hueco «Foto pendiente», así no hay CLS). `images.remotePatterns` solo admite el bucket del proyecto (sacado de `NEXT_PUBLIC_SUPABASE_URL`); una URL de otro sitio no se pide nunca (sale «Foto pendiente»), para no mandar la IP del cliente a terceros. Sin foto: `FotoPendiente` (4:5, `data-todo="TODO-MATERIAL"`); el mockup pixel ya no se usa fuera de la lavandería (`ProductArt` borrado).
   - **Más adelante**, si hacen falta fotos de más de 4 MB: subida directa del navegador a Storage con URL firmada (`createSignedUploadUrl`, que emite el servidor tras comprobar el rol) y recodificación después (función o trabajo que lea el original, lo pase por sharp y lo sustituya), o reducir la foto en el navegador antes de enviarla.
10. **«Mostrar “quedan X”»** (`show_left`) llega a la tienda: sin él, la tarjeta no dice cuántas quedan.
11. **Inicio**: «Lo urgente» añade «Última unidad: <pieza> · <talla>» con enlace a la pieza (datos reales del Market); el taller no lo ve.
12. **Modo demo**: piezas del canvas (`src/modules/market/demo.ts`); lo que el canvas no da (descripción, arte, algunos soportes) va como `TODO-MATERIAL`. Ninguna escritura: las acciones avisan «Modo demo: no se guarda nada.» y no se sube nada.

### Desviaciones del canvas

- La ficha añade **soporte** (tipo de prenda) y **arte**: en el modelo de datos una pieza es arte × soporte y las tallas salen del soporte.
- Los márgenes del canvas no se copian: se calculan con `margin.ts`; en demo solo la hoodie tiene coste (el resto «Sin coste»).
- El canvas no dibuja borradores versionados de una pieza publicada; aquí no los hay (ver 8).
- Fotos sin arrastre: «Mover antes»/«Mover después», que funcionan sin JavaScript y con teclado.

### Supuestos que conviene confirmar

- Fotos de hasta 4 MB (lo que cabe en una función de Vercel). Una foto de móvil sin recortar puede pasar: el panel pide exportarla más ligera. Si se queda corto, subida directa con URL firmada (ver 9).
- Al quitar una foto se borra primero la fila (deja de salir) y luego el archivo; si el archivo no estaba en el bucket, se avisa para revisarlo en Storage.
- Margen con el precio más bajo cuando las tallas tienen precios distintos.

## Supuestos que conviene confirmar

- Acceso en **tres pasos** (código por correo y luego código de app). El canvas dibuja email → código de app; Supabase necesita un primer factor, y con código por correo no hay contraseñas que guardar.
- Sesión de 12 h: se configura en Supabase (*Auth → Sessions → Time-box*), no en código; sin esa opción la sesión dura lo que diga Supabase. Por eso la pantalla de acceso no promete las 12 h.
- Arrastrar tarjetas en el tablero: de momento se mueve desde la ficha del encargo (botón «Pasar a…» y selector). El arrastre es una mejora de interfaz encima de la misma función.
- «Presupuesto PDF», «Enviar enlace de pago» (Stripe Payment Link para la señal) y «Correo al segmento» del canvas quedan para el siguiente bloque.

## Puesta en marcha (cuando toque, en un proyecto de prueba)

1. Ejecutar `web/supabase/migrations/20261216090000_panel_crm.sql` después de la de la tienda, y luego `20261216120000_panel_pedidos.sql` y `20261216130000_panel_market.sql`. Esta última crea el bucket público `productos` (4 MB, solo WebP) y sus políticas si existe el esquema `storage` (en Supabase, siempre); si no, crear el bucket a mano con esos datos.
   En Stripe (modo prueba), añadir al endpoint del webhook los eventos `refund.created`, `refund.updated`, `refund.failed` y `charge.refunded`.
2. Supabase → *Auth → Providers → Email*: activar, desactivar «Allow new users to sign up» y poner en la plantilla del correo el código (`{{ .Token }}`).
3. Supabase → *Auth → Multi-Factor*: activar TOTP. Opcional: time-box de sesión a 12 h.
4. Crear los usuarios del equipo en *Auth → Users* y darles rol: `insert into public.staff (user_id, name, role) values ('<uuid>', 'Albert', 'dueno');`
5. **Comprobar Storage de verdad antes de fusionar** (los tests usan un esquema `storage` simulado: prueban las políticas, no la API). Con `supabase start` y las migraciones:
   - dueño y tienda (aal2) suben una foto desde `/panel/market/<slug>`: sale en la ficha y, publicada, en la tienda con `/_next/image`; el archivo guardado es WebP y sin EXIF (`exiftool` o `sharp(...).metadata()`);
   - quitar la foto la borra también del bucket;
   - el taller y un dueño sin aal2 no pueden subir ni borrar;
   - con la clave anónima, `storage.from('productos').list('<uuid de la pieza>')` devuelve vacío, pero la URL pública de una foto se descarga;
   - una foto de más de 4 MB da «La foto pasa de 4 MB…» (y en Vercel, igual).

## Siguientes bloques (propuesta)

1. **Operación**: ~~Pedidos~~ (hecho, ver «Pedidos (02–03)»), ~~Market y stock~~ (hecho, ver «Market y Pieza (04–05)»), Colecciones y drops.
2. **Control**: Taller (órdenes y fichaje de horas, que alimenta `custom_items`), Finanzas (gastos, comisiones, margen por colección), Contenido web, Ajustes y equipo (invitar, roles, tarifas).
3. CRM, segunda vuelta: enlace de pago de la señal, PDF de presupuesto, correos a segmentos solo con consentimiento, arrastre en el tablero.
