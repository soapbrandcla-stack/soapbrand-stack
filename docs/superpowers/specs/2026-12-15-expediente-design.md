# Web SOAPBRXND · dirección «Expediente» — diseño

**Fecha:** 2026-12-15 · **Estado:** aprobado (conversación del 15/12, canvas «SOAPBRXND web: tres direcciones», artboard C2) e implementado: Fase 1 fusionada en `main` el 16/12 (PR #1)

## Intención

Web para **clientes particulares** (el portfolio para empresas es otro proyecto, independiente). Profesional, pero con una idea fija: el diseñador **odia su trabajo**. Eslogan: *Are you sure you're going to wear this shit???* (el neón de marca). Las descripciones de las prendas insultan la propia pieza.

## Objetivos

- Identidad: fondo negro, **neón rojo** (`#ff3a2f`), **Pinyon Script** para nombres de colecciones y piezas, IBM Plex Sans / Mono para el resto. Motion con propósito (neón que parpadea una vez al entrar, franja en movimiento, sello «VENDIDA», lavadora girando), respetando `prefers-reduced-motion`. Nada noventero: el neón es luz, no decoración.
- Secciones: **Colecciones · Biografía · Diseño gráfico · Archivo · Market · Customs**, más la **lavadora** (drops con contraseña).
- **Market:** solo piezas disponibles, de unidades limitadas o únicas, con «QUEDAN n» y «X personas mirando». Lo agotado pasa al **Archivo** con el sello VENDIDA.
- **Pago:** Stripe Checkout con tarjeta, Link y **PayPal**. Bizum queda fuera (16/12): exigiría mostrar el NIF en la web, y no se va a publicar.

## No objetivos (fase 1)

Cuentas de usuario, misiones diarias, easter eggs en envíos, cola de entrada a la web, gente mirando en directo (el contador es decorativo), panel de administración propio, Daniel con IA. Quedan para la fase 2.

## Anti-objetivos

- Que el tono insultante tape la información de compra (precio, talla, unidades, envío): eso siempre claro.
- Romper la tienda que ya funciona (catálogo Supabase, reservas, webhook) o la lavandería pixel.

## Restricciones

- Se construye sobre `web/` (Next 16 + Supabase + Stripe, fases A y B ya hechas). Las reglas de dinero y stock de `web/README.md` no cambian.
- La lavandería pixel deja la portada y pasa a `/lavanderia`, intacta.
- Material: logotipo (emblema de tres óvalos) y neón del eslogan en `public/marca/`; fotos de Organic Fusion y Sweet Temptation en `public/colecciones/`.

## Enfoques considerados

1. **Re-tema + páginas nuevas sobre `web/`** (elegido): variables CSS a la paleta Expediente, portada nueva, páginas nuevas, lavandería a `/lavanderia`. Reaprovecha catálogo, bolsa, checkout y tests.
2. Web estática nueva aparte con funciones sueltas para Stripe: más rápida de montar, pero duplica stock y pagos que ya están resueltos y probados.
3. Reescribir `web/` con Tailwind/Framer Motion: más trabajo sin ganancia para el usuario en la fase 1.

## Decisiones del constructor (revisables)

- Colecciones y textos de biografía/diseño gráfico viven en `src/data/` (no en Supabase) hasta que haya panel.
- El formulario de customs manda un correo por Resend a `ORDER_NOTIFY_EMAIL`; sin claves, enseña el email de contacto.
- Precios, NIF, ciudad y textos legales reales quedan como `[PENDIENTE]`.
