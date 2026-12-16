# Misiones diarias («El parte») · diseño

**Fecha:** 2026-12-16 · **Estado:** propuesta (Fase 2, Bloque 4), pendiente del OK del dueño
**Plan:** [`plans/2026-12-16-misiones-diarias.md`](../plans/2026-12-16-misiones-diarias.md)
**Depende de:** [cuentas de cliente](2026-12-16-cuentas-cliente-design.md) (identidad por email verificado). **Toca:** la lavandería (`docs/LAVANDERIA.md`: pieles de Pompa, calcetines), las llaves (`drop_keys`) y, opcionalmente, los [easter eggs](2026-12-16-easter-eggs-envios-design.md).

## 1. Objetivo y para quién

**Para quién:** quien sigue la marca entre drops y no tiene nada que comprar ese día. Los drops son escasos y espaciados; entre uno y otro, la web no da motivos para volver.

**Objetivo:** una razón pequeña para pasar cada día que **no cueste margen**, que no se pueda exprimir con bots o cuentas falsas, y que encaje con la idea de la marca: el diseñador odia su trabajo, así que **las misiones son trabajo**. El cliente «ficha» (como en la barra de la web, `FICHADO 09:00 · LLEVO … ODIANDO ESTO`) y rellena su propio **parte de horas**. Se paga, como al diseñador, en cualquier cosa menos dinero.

**No objetivos:** descuentos, puntos canjeables por euros, sorteos de producto, «comparte en redes para ganar», reseñas a cambio de algo, misiones que exijan comprar.

## 2. Opciones (qué se gana)

| | A. Puntos canjeables por descuento | **B. Recompensas sin valor monetario + acceso (recomendada)** | C. Sorteos entre quienes completan |
|---|---|---|---|
| Qué | X puntos = Y € de descuento | Pieles y muebles para la lavandería, sellos en «Tu expediente» y, por constancia, **una llave de acceso anticipado** nominal por drop (cupo limitado) | Una pieza al mes entre participantes |
| Margen | Lo rompe: son descuentos con otro nombre, y en piezas únicas o tiradas de 10 cada euro cuenta | **0 €** en cosméticos; la llave no rebaja nada, adelanta el turno | Coste de una pieza al mes |
| Trampa | Incentivo alto para granjear cuentas | Bajo en cosméticos; la llave es nominal, intransferible y con cupo | Incentivo alto; muchas cuentas = más papeletas |
| Legal | Condiciones del programa, IVA de descuentos, provisiones | Mínimo: condiciones simples, sin valor económico | Bases del sorteo y revisión fiscal (TODO legal) |
| Tono | Club de fidelización genérico | «Te pago en especie, como a mí» | Neutro |

**Recomendación: B.** Cero coste en margen, lo único con valor real (la llave) ya es un mecanismo de la tienda y se puede acotar, y es lo que mejor encaja con el chiste de la marca. A queda descartada por margen; C por riesgo legal y de granjeo.

### Qué se gana, en concreto

| Recompensa | Cuándo | Coste | Dónde se ve |
|---|---|---|---|
| **Sello** del parte (uno por misión completada) | Cada día | 0 € | «Tu expediente» → «Tu parte de horas» (rejilla semanal tipo hoja de fichar) |
| **Piel o mueble** de la lavandería | Semanas completas (5 fichajes en 7 días) | 0 € (diseño: TODO-MATERIAL, dibujar 4–6 al principio) | Vestidor de Pompa y sala; ya existe el mecanismo `locked` de `SKINS` |
| **Llave nominal** del próximo drop | 4 semanas completas y cuenta con más de 28 días | 0 € de margen; consume cupo de llaves | Expediente → «Llaves»; solo la canjea ese email con sesión |
| (Opcional) **Nota en el paquete** | Quien tenga 8 semanas y haga un pedido | Minutos de taller, ver easter eggs | Dentro de la caja |

El cupo de llaves por misiones es un **porcentaje de las llaves del drop** que fija el dueño (propuesta: como mucho el 20 %). Si se acaba, la recompensa pasa a ser el sello «Llave pendiente: no quedaban. Como mis vacaciones.» y no se acumula para el siguiente.

## 3. Flujo

1. **El parte del día** se ve en `/expediente/parte` (con sesión) y como tarjeta pequeña en la portada («PARTE DE HOY · 0/2 · Fichar →»). Sin sesión, la tarjeta invita a entrar; no hay progreso anónimo que se pierda.
2. **Misiones del día:** dos como máximo, del catálogo que el dueño prepara por semanas (no a diario: que no le añada trabajo diario). Tipos:
   - **Fichar** (siempre): botón «Fichar». Un fichaje por día natural en `Europe/Madrid`.
   - **Pregunta del parte**: una pregunta cuya respuesta está en la web («¿Qué hora pone en la barra que ficho?», «¿Cuántas unidades tenía <pieza> en su drop?», «¿Qué insulto lleva la descripción de…?»). Se responde eligiendo entre 3–4 opciones; la correcta solo la sabe la base (hash con sal). Un intento por día.
   - **Encargo de la lavandería**: encontrar un objeto del día en `/lavanderia` (el calcetín de hoy, en una baldosa que cambia). Da sello y nada más: es un juego en el navegador y se puede hacer trampa; por eso **no cuenta para la llave**.
3. **Semana completa:** 5 fichajes en 7 días. Se permite **un día de «baja» a la semana** que no rompe nada (no hay rachas que se pierdan por un día: nada de ansiedad de racha). Tono: «Hoy no has fichado. Yo tampoco quería.»
4. **Llave:** al cumplir 4 semanas, si hay cupo y la cuenta tiene más de 28 días, se crea una llave **ligada a ese email** para el próximo drop con fase `llave`. Se avisa en el expediente (y por correo solo si tiene consentimiento de comunicaciones).

## 4. Pantallas

```
EXPEDIENTE · PARTE DE HORAS · SEMANA 51                              (x-mono)
Tu parte.                                                            (h2)
            L    M    X    J    V    S    D
Fichar      ●    ●    ○    ●    ·    ·    ·        (● fichado · ○ baja · · por venir; con texto, no solo símbolo)
Pregunta    ✓    ✗    —    ✓
Semanas completas: 3/4 para la llave del próximo drop.

HOY
[ Fichar ]   «Has fichado a las 10:42. Llevas 0 horas odiando esto: enhorabuena, eres mejor que yo.»
Pregunta del parte: ¿Qué hora pone en la barra que ficho?
( ) 08:00   ( ) 09:00   ( ) 10:00          [Responder]
Encargo de la lavandería: hoy se ha perdido un calcetín cerca de las lavadoras. → Ir a la lavandería
```
Accesibilidad: la rejilla es una `<table>` con encabezados de fila y columna y texto en cada celda («Fichado», «Baja», «Pendiente»); las opciones son `radio` en un `fieldset` con `legend`; el resultado se anuncia con `role="status"`. Sin confeti; el sello aparece con una animación corta que se apaga con `prefers-reduced-motion`.

## 5. Modelo de datos

Migración nueva; reglas de siempre (RLS, sin permisos para `anon`/`authenticated`, públicas solo a `service_role` y llamadas con el email de la sesión).

```
missions            id uuid pk, slug text unique, kind text check (kind in ('fichar','pregunta','sala')),
                    title text (≤ 120), body text (≤ 500), options jsonb (pregunta: ["…","…","…"]),
                    answer_hash text (pregunta: sha256(sal || índice)), counts_for_key boolean,
                    active_on date (null para «fichar», que es diaria), created_by uuid, created_at
mission_done        id uuid pk, email text, mission_id uuid references missions, day date,
                    ok boolean, created_at, unique (email, mission_id, day)
rewards             id uuid pk, email text, kind text check (kind in ('sello','piel','mueble','llave','nota')),
                    ref text (slug de piel/mueble o id de drop_keys), reason text, granted_at,
                    unique (email, kind, ref)
drop_keys (+)       bound_email text null, source text check (source in ('manual','mision','huevo')) default 'manual'
drops (+)           mission_key_share numeric(4,3) default 0 check (between 0 and 1)
```
- `day` lo calcula la base: `(now() at time zone 'Europe/Madrid')::date`. Nunca lo manda el navegador.
- La sal de las preguntas está en `settings` (no legible desde fuera).

| Función | Para | Qué hace |
|---|---|---|
| `missions_today(p_email text) returns jsonb` | servidor | Misiones de hoy, hechas o no, semana en curso y progreso a la llave |
| `mission_clock_in(p_email text) returns jsonb` | servidor | Ficha hoy; idempotente |
| `mission_answer(p_email text, p_mission uuid, p_choice int) returns jsonb` | servidor | Un intento; `{ ok }`; guarda el intento aunque falle |
| `mission_room_found(p_email text, p_token text) returns jsonb` | servidor | El token del objeto del día sale de `/api/room` firmado con fecha; solo sello |
| `missions_grant_week(p_email text)` | interna | Al cerrar una semana completa: piel o mueble; a las 4, llave si hay cupo |
| `admin_missions(p_from date, p_to date)`, `admin_mission_save(p_data jsonb)`, `admin_missions_stats()` | dueño, tienda | Preparar la semana y ver uso |

El canje de una llave ligada exige sesión del mismo email (lo comprueba el flujo de llaves de la Fase F).

## 6. Riesgos

| Tipo | Riesgo | Qué se hace |
|---|---|---|
| Trampa | Granjear cuentas para sacar llaves | La llave exige 4 semanas y cuenta con 28 días; es nominal; cupo por drop; captcha en el acceso si hay abuso; el dueño ve en el panel cuántas llaves salen por misiones |
| Trampa | Responder la pregunta por fuerza bruta | Un intento por día y misión; la respuesta no viaja al navegador |
| Trampa | Trucar el juego de la sala | No cuenta para la llave (solo sello) |
| Legal | Que se considere un programa de fidelización con valor económico | Sin valor monetario, sin canje por dinero ni descuentos; condiciones de una página en lenguaje claro |
| Legal | Comunicaciones | Avisos por correo solo con consentimiento; si no, solo en el expediente |
| Producto | Que la llave por misiones quite sitio a compradores fieles | Cupo pequeño y revisable; medir quién compra con esas llaves |
| Bienestar | Rachas que generan ansiedad | No hay rachas que se rompan; un día de baja semanal; tono que se ríe del trabajo, no de quien falla |
| Coste | Trabajo del dueño escribiendo preguntas | Preparar por semanas (7 preguntas) desde el panel; si una semana no hay preguntas, solo se ficha |
| Accesibilidad | Juego de la sala inaccesible para algunos | El encargo de la sala nunca es necesario para la semana ni para la llave |

## 7. Cómo se mide

- **Vuelta a la web:** personas con sesión que fichan al menos 3 días a la semana; retención a 4 semanas.
- **Margen:** 0 € de descuento atribuible a misiones (por diseño; se comprueba en Finanzas).
- **Llaves:** emitidas por misiones / cupo; % canjeadas; % de compras con llave de misión.
- **Trampa:** cuentas con fichaje diario sin ninguna otra actividad; respuestas correctas en menos de 2 s.

## 8. Preguntas abiertas para el dueño

1. ¿Te gusta el marco «el cliente ficha y rellena su parte»?
2. **Llave como recompensa:** ¿sí? ¿Qué cupo por drop (propuesta: como mucho el 20 % de las llaves)?
3. ¿Quién escribe las preguntas semanales y quién dibuja las pieles y muebles? (Material: TODO-MATERIAL.)
4. ¿Nota en el paquete para quien lleve 8 semanas (enlaza con los easter eggs)?
5. ¿Empezamos sin el encargo de la lavandería (solo fichar y pregunta) y lo añadimos después? Recomendado: sí.
