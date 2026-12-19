# Informe · Fase 2 · turno autónomo (16–19 dic 2026)

## Resumen
1. Los **15 paneles del back-office están hechos** y fusionados en `claude/fase-2`. Esto incluye Taller, Finanzas, Contenido web y Ajustes, y el bloque 3 entero: arrastrar tarjetas, presupuesto PDF, enlace de pago de la señal y correos a segmentos.
2. **Todo está en modo test y en local:** Stripe solo `sk_test_`, Supabase solo PGlite y demo. No se ha aplicado ninguna migración en remoto, no se ha enviado ningún correo y no se ha tocado `main`.
3. **Cada tarea pasó por revisión de código y de seguridad.** Hubo arreglos y una segunda revisión, y se fusionó con la CI en verde (lint, unitarias, build, typecheck, e2e con axe y Lighthouse móvil ≥ 90).
4. **El bloque 4 (cuentas, cola del drop, misiones, sorpresas, Daniel con IA) está en specs y planes** en el PR #24, en borrador y sin código de producto.
5. **Para estrenarlo de verdad hace falta tu configuración** (Supabase de test, Auth, Stripe test, secretos) y que apruebes los colores del panel, una edición de la spec y las preguntas del bloque 4.

## Estado de los 15 paneles
| # | Panel | Estado | PR |
|---|---|---|---|
| 00 | Acceso (correo + código del correo + TOTP, aal2) | Hecho | #13 |
| 01 | Inicio (ventas, margen medio real, taller de la semana, lo urgente) | Hecho | #13, #27, #28, #29 |
| 02–03 | Pedidos y Pedido (estados, seguimiento, reembolso Stripe test, etiquetas, CSV) | Hecho | #25 |
| 04–05 | Market y Pieza (alta y edición, stock por variante, fotos reales, publicar; agotada → Archivo) | Hecho | #26 |
| 06 | Colecciones y drops (estados, fechas, llaves con HMAC, lista de espera con doble opt-in) | Hecho | #27 |
| 07–08 | Customs y Custom (embudo, arrastrar, presupuesto PDF, enlace de pago) | Hecho | #13, #32 |
| 09–10 | Clientes y Cliente (segmentos, consentimiento, RGPD, correos a segmentos sin envío) | Hecho | #13, #33 |
| 11 | Taller (órdenes, fichajes, materiales) | Hecho | #28 |
| 12 | Finanzas (margen real, gastos, impuestos, CSV) | Hecho | #29 |
| 13 | Contenido web (borrador, vista previa, historial) | Hecho | #30 |
| 14 | Ajustes y equipo (invitar, roles, envíos, tarifa, empresa) | Hecho | #31 |

## PR del turno
| PR | Qué | Estado |
|---|---|---|
| [#22](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/22) | Casa en orden: Dependabot y CI a `claude/fase-2`, docs sin Bizum | Fusionado |
| [#13](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/13) | Panel y CRM (acceso, Clientes, Customs) | Fusionado tras revisión |
| [#25](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/25) | Pedidos y Pedido | Fusionado |
| [#26](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/26) | Market, Pieza y fotos reales en la tienda | Fusionado |
| [#27](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/27) | Colecciones y drops, llaves, lista de espera, ventas en Inicio | Fusionado |
| [#28](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/28) | Taller | Fusionado |
| [#29](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/29) | Finanzas y margen medio en Inicio | Fusionado |
| [#30](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/30) | Contenido web | Fusionado |
| [#31](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/31) | Ajustes y equipo | Fusionado |
| [#32](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/32) | Customs: arrastrar, presupuesto PDF y enlace de pago | Fusionado |
| [#33](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/33) | Correos a segmentos (sin envío) | Fusionado |
| [#24](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/24) | Bloque 4: specs y planes | Borrador, para aprobar |
| [#23](https://github.com/soapbrandcla-stack/soapbrand-stack/pull/23) | `claude/fase-2` → `main` | Borrador, no se fusiona |

Último estado verificado: lint 0 errores, 909 pruebas unitarias y PGlite, build y typecheck verdes, e2e 356 pasan y 10 saltadas.

## Para aprobar
- **Specs del bloque 4 (PR #24):**
  - **Cuentas de cliente:** acceso con enlace al correo, pedidos y datos propios, exportación y borrado.
  - **Cola del drop:** turnos justos y un contador «personas mirando» que no puede mentir. La recomendación es quitar ya el contador actual.
  - **Misiones diarias:** retos pequeños con llaves como premio, con un tope por drop.
  - **Sorpresas en los envíos:** un detalle en el paquete con presupuesto por pedido; la sorpresa rara, solo cosmética.
  - **Daniel con IA:** asistente con aviso de IA obligatorio, con Haiku 5.5 primero y un tope de gasto diario.
- **Colores del panel:** verde `#7fd1a8`, ámbar `#f2b84b` y texto secundario `#9a968f`. Se usan solo como variables CSS de `panel.css`.
- **Textos nuevos del panel:** los saludos y estados vacíos con guiño, y la confirmación de customs. Están en las pantallas y en la spec `docs/superpowers/specs/2026-12-16-panel-crm-design.md`.
- **Edición de la spec general:** las funciones `admin_*` se conceden a `authenticated` y cada una comprueba rol y aal2. La spec decía «solo service_role».
- **Clave de servicio de Supabase en el servidor:** se usa solo para crear y borrar la cuenta de una persona invitada al equipo, con el registro cerrado. Nunca llega al navegador.

## Decisiones y supuestos
- **Precios e IVA:** los precios llevan siempre el IVA del 21 % incluido. Los importes van en céntimos.
- **Fotos de prendas:** son las reales o «Foto pendiente». Los mockups pixel quedan solo en la lavandería.
- **Pagos:** sin Bizum en ningún sitio, ni en el panel, ni en los datos de ejemplo, ni en el presupuesto. Se paga con tarjeta, Link o PayPal.
- **Datos de empresa:** se guardan en Ajustes para documentos internos y no se ven en la tienda. El NIF sale como `[PENDIENTE]` en el presupuesto.
- **Roles:** la Tienda no ve el Taller. Manda la spec general sobre el canvas de Ajustes («Tienda: Taller ver»).
- **Correos:**
  - Las invitaciones al equipo no mandan correo: el panel da el texto para pasarlo a mano.
  - Los correos a segmentos solo tienen vista previa, y el envío está desactivado en el servidor.
- **Finanzas:**
  - La comisión de Stripe es estimada (1,5 % + 0,25 €) y sale marcada como tal.
  - El envío que paga el cliente no cuenta como ingreso mientras no se guarde el coste real.
  - Los gastos de materiales no restan dos veces.
- **Presupuesto PDF:** es una hoja A4 que se guarda desde el diálogo de impresión, sin dependencias nuevas.
- **Contenido web:**
  - Los valores por defecto son los textos que la tienda ya tenía.
  - Los legales no se editan desde el panel.
  - El eslogan del neón es de solo lectura.
- **Taller:** al pagar un pedido no se crea ninguna orden sola; se usa «Pasar a taller».
- **PR de Dependabot:** los #17–#21 no se cierran hasta que la configuración llegue a `main`, porque solo se lee desde ahí.

## Bloqueos y preguntas
1. **«N personas mirando» en los drops.**
   - Opción A: quitarlo ya.
   - Opción B: dejarlo hasta tener la cola.
   - Recomiendo la A: hoy no es un dato real.
2. **Daniel con IA.**
   - Opción A: Haiku 5.5 con un tope diario.
   - Opción B: Sonnet 5.5.
   - Recomiendo la A, y pasar a Sonnet 5.5 solo si la evaluación lo pide. Falta saber si Daniel es una persona real y si acepta que una IA hable con su nombre (art. 50 del Reglamento de IA).
3. **Pendientes del bloque 4:**
   - llaves como premio y su cupo por drop
   - presupuesto de las sorpresas
   - alcance de la cola
   - plazos de entrega reales
   - exportación RGPD con las notas del CRM

   Las preguntas están en el cuerpo del PR #24.
4. **Antes de activar correos a segmentos** hace falta una ruta de baja de marketing firmada. Ahora no se puede enviar nada.
5. **Contradicción entre specs de Inicio:** «Piezas en cola» o «órdenes por hacer». No la he resuelto; hoy sale lo que dice el canvas.

## Configuración que tienes que hacer
- **Supabase de test (en tu cuenta Gmail):**
  - Crea el proyecto y aplica las migraciones de `web/supabase/migrations/` en orden.
  - Crea el bucket `productos`.
  - Activa Auth con código por correo y MFA TOTP, con el registro cerrado.
  - Crea tu usuario de dueño en `staff`; el resto del equipo se invita desde Ajustes.
  - Programa la purga diaria con `pg_cron` (lista de espera).
- **Vercel, variables de entorno** (sin `NEXT_PUBLIC_` para los secretos):
  - `NEXT_PUBLIC_SUPABASE_URL` y la clave pública (también en el build)
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `STRIPE_SECRET_KEY` (`sk_test_…`) y `STRIPE_WEBHOOK_SECRET`
  - `RATE_LIMIT_SECRET`, `DROP_KEY_SECRET` y `WAITLIST_SECRET`
  - Resend (cuando toque)
- **Stripe test:**
  - Webhook con `checkout.session.completed`, `charge.succeeded`, `charge.refunded`, `refund.created`, `refund.updated` y `refund.failed`.
  - Payment Links activos con tarjeta, Link y PayPal.
  - Un pago de prueba de un enlace de señal.
- **GitHub:** secretos de test para que el e2e con Stripe real corra en CI, si lo quieres.
- **Comprobar en el proyecto de test:**
  - la lectura de `auth.mfa_factors`
  - `createUser` con el registro cerrado
  - que «Publicar cambios» refresca la tienda

## Material que falta (`TODO-MATERIAL`)
- Fotos reales de cada prenda; sin ellas sale «Foto pendiente».
- Validez del presupuesto, en días.
- Datos de empresa: razón social, domicilio y correo. El NIF sigue `[PENDIENTE]` en la web y en los legales.
- Textos de intro de colecciones y biografía donde el canvas pone `[…]`.
- Nombres de las personas del equipo.
- Cifra de «Aparta para impuestos» en la demo.

## Deuda técnica y riesgos
- **Stripe:**
  - No se guarda la comisión real ni el coste real del envío, así que el margen es estimado.
  - El checkout de pedidos no comprueba la moneda (es anterior a este turno).
- **Formulario de `/customs`:** sin límite por IP ni captcha.
- **Purgas de conservación:** no hay purga del CRM, y la de la lista de espera falta programarla.
- **Datos del cliente:** sin exportación de los datos del cliente (derecho de acceso). Se cubre con las cuentas del bloque 4.
- **Paquetes:** `server-only` no está instalado; se usa una comprobación a mano y un test.
- **Cabecera `x-forwarded-for`:** se confía en ella para los límites por red.
- **Taller:** un temporizador abierto por alguien inactivo bloquea cerrar la orden. Hay una propuesta en la spec.
- **Market:** una pieza publicada que baja a 0 sin ventas pasa al Archivo como VENDIDA.
- **Equipo:**
  - Si falla enlazar la cuenta recién creada de un invitado, queda huérfana.
  - Hay una carrera muy improbable al borrar cuentas de invitaciones caducadas.
- **Enlaces de pago:** no se desactivan solos al perder o cobrar el custom (la ficha avisa). La fecha del presupuesto es la de impresión.
- **Tamaño:** el recuento de audiencia por segmento va cliente a cliente; vale para el tamaño actual.
- **Pruebas:** nada se ha probado contra un Supabase ni un Stripe reales; solo PGlite, demo y simulaciones.

## Próximo turno (top 5)
1. Montar el proyecto Supabase de test y Stripe test, y probar de punta a punta: pedido, pago, reembolso, señal por enlace e invitación.
2. Guardar la comisión real de Stripe y el coste del envío, para un margen exacto.
3. Ruta de baja de marketing firmada, y después el envío real de campañas con Resend (si lo apruebas).
4. Cuentas de cliente (bloque 4), con exportación y borrado de datos.
5. Límite por IP en `/customs` y purgas programadas del CRM. Si sobra, el JS de la portada (TBT) y el `as unknown as` de `PAYMENT_METHODS`.

## Qué hizo cada subagente
- **Back-end y datos:** las migraciones de Pedidos, Market, Drops, Taller, Finanzas, Contenido, Ajustes, pagos de Customs y campañas, con sus funciones `admin_*`, RLS, auditoría y pruebas PGlite.
- **Front-end del panel:** las pantallas móvil primero en modo demo, el arrastre accesible y la hoja de presupuesto.
- **Producto y UX (bloque 4):** 5 specs y planes, y 2 prototipos (cola del drop y Daniel).
- **Revisor de código y revisor de seguridad y datos personales:** revisión de cada PR y segunda revisión de cada arreglo. En total encontraron 3 críticos y unos 20 importantes; todos están arreglados antes de fusionar.
- **QA:** e2e con axe en escritorio y móvil, capturas a 375 y 1440 en `docs/turnos/capturas/2026-12-16/` y Lighthouse móvil en la CI.
- **Revisor de marca:** se revisó dentro de cada revisión: sistema Expediente, humor solo en saludos y vacíos, y pagos y legales sin bromas.
- **Interrupciones:** el límite de uso cortó el trabajo seis veces (5 horas o semanal). Se retomó cada vez sin perder commits.
