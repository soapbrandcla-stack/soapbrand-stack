# Cola de entrada del drop y contador que no miente · diseño

**Fecha:** 2026-12-16 · **Estado:** propuesta (Fase 2, Bloque 4), pendiente del OK del dueño
**Plan:** [`plans/2026-12-16-cola-drop.md`](../plans/2026-12-16-cola-drop.md) · **Prototipo:** [`docs/prototipos/cola-drop.html`](../../prototipos/cola-drop.html)
**Se apoya en:** `PLAN_ECOMMERCE.md` §3 («Que no se rompa el día del drop»), `EQUIPO.md` Fase F, `web/src/modules/catalog/{domain,market}.ts`, migración `20261115120000_tienda.sql` (`drops`, `holds`, `checkout_create`, `drop_keys`).

## 1. Objetivo y para quién

**Para quién:** quien espera un drop (piezas únicas o de pocas unidades) y llega a la hora de apertura junto con otras personas, y el dueño, que quiere que ese momento sea justo y no se caiga.

**Objetivos:**
1. **Justicia:** llegar a las 19:59:59 con un bot que recarga no da ventaja sobre quien llegó a las 19:50 con el móvil. Lo que se promete («sorteo», «posición») es verdad.
2. **Que no se rompa:** el pago y las reservas ya son atómicos (`checkout_create`, `holds`); la cola limita cuánta gente intenta pagar a la vez para que nadie vea errores.
3. **Un contador que no miente:** todo número de «gente» que se enseñe es una medida real y reciente, o no se enseña.

### Lo que hay hoy y por qué es un problema

`watchers(slug)` en `src/modules/catalog/market.ts` devuelve un número **fijo por pieza** (2–14, calculado del slug) y `PieceCard.tsx` lo pinta como **«N personas mirando esta pieza»** en la portada y el Market. El código dice «decorativo», pero el texto lo presenta como un dato. Un indicador falso de demanda es una práctica comercial engañosa (Ley 3/1991 de Competencia Desleal, actos de engaño; Directiva 2005/29/CE) y las autoridades de consumo europeas lo citan expresamente entre los «patrones oscuros». Además choca con la promesa de la marca: *agotado es agotado*, y «QUEDAN 3/10» sí es real.

**Propuesta inmediata (independiente del resto, una PR pequeña):** quitar `watchers()` y esa línea de la tarjeta. Ver opciones en §2.2.

## 2. Opciones

### 2.1 La cola

| | A. Sin cola: solo defensas | **B. Sala de espera propia con sorteo al abrir (recomendada)** | C. Sala de espera de un tercero |
|---|---|---|---|
| Cómo | Lo de la Fase F: captcha invisible en el checkout, límite por cliente y talla, reservas. La página del drop se sirve igual a todos | Un drop puede marcarse «con cola». 15 min antes de abrir se abre la sala; quien entra antes de la hora recibe un número de sorteo secreto; a la hora se ordena por ese número; después, por orden de llegada. Se dejan pasar turnos de N personas con 10 min para meter en la bolsa y empezar a pagar | Cloudflare Waiting Room o Queue-it delante de la web |
| A favor | Cero trabajo extra; suficiente si la demanda es baja | Justa y explicable; la posición es real; se activa por drop; no necesita cron (la admisión se calcula al consultar el estado); usa las tablas y reglas que ya existen | Probado a gran escala |
| En contra | Ante un pico, gana quien recarga más rápido; los errores de «se acabó mientras pagabas» se ven más | Trabajo de backend y frontend (≈ un bloque); otra cosa que probar con carga | Plan de pago (precio: TODO-MATERIAL); obliga a poner Cloudflare delante de Vercel; el texto y el tono no son los nuestros; la cola no sabe de stock |

**Recomendación: B, apagada por defecto y encendida por drop**, más A siempre (las defensas de la Fase F hacen falta con o sin cola). Con tiradas de 1 a 10 unidades, el problema real no es el tráfico sino la justicia y los bots; B lo resuelve con poco y sin terceros. Si un drop esperara decenas de miles de visitas, se revisa C.

### 2.2 Qué hacer con `watchers()`

| | Qué se enseña | Veredicto |
|---|---|---|
| 1. **Quitarlo ya** | Nada en la tarjeta | **Recomendado ahora.** Las tarjetas se pintan en el servidor; cualquier número estaría viejo al llegar |
| 2. Broma sin número | «Mirando: no lo sé y no me lo invento.» | Aceptable si el dueño quiere conservar el hueco; no aparenta un dato |
| 3. Número real en cada tarjeta | Presencia por pieza en el Market | Descartado: coste de escrituras por cada visita a la portada para un dato que casi siempre sería 0 o 1 |
| 4. **Número real donde importa** | En la ficha de una pieza de un drop abierto y en la cola | **Recomendado con la cola** (§3.3) |

## 3. Flujo

### 3.1 Antes de abrir (drop con cola)

1. Fase `anunciado` o `llave`: la página del drop enseña la cuenta atrás y «La sala de espera abre a las 19:45». Quien tiene llave compra en fase `llave` sin cola (la llave ya es un acceso nominal y limitado).
2. A `opens_at − 15 min`, el botón pasa a «Entrar en la sala». Entrar crea un **ticket**: token aleatorio en cookie `sbx_cola_<drop>` (`httpOnly`, necesaria, sin banner) y, en la base, su hash, un **número de sorteo** aleatorio (`gen_random_bytes`) y la marca «llegó antes de abrir». Un captcha invisible protege la entrada.
3. En la sala: «Estás dentro. A las 20:00 se sortea el orden entre quienes estéis aquí. Ahora sois **n**.» (n = tickets vivos: vistos en los últimos 2 min). No hay posición todavía porque aún no existe.

### 3.2 A la hora y después

4. A `opens_at`, cada ticket «de antes» tiene posición = su puesto en el sorteo; los que llegan después van detrás por orden de llegada. El orden **no cambia** después.
5. **Admisión perezosa:** cada consulta de estado (`queue_status`, cada 15 s desde la página) admite, bajo un candado, a los siguientes tickets vivos mientras haya menos de `queue_batch` turnos activos. Un ticket que no se ha visto en 2 min pierde el sitio (se avisa: «Si cierras esta pestaña más de 2 minutos, pierdes el sitio»).
6. **Tu turno:** 10 min para meter en la bolsa y empezar el pago. A los 8 min, aviso con botón «Necesito más tiempo» (+5 min, una vez). Al crear el pedido, el turno termina como `usado` y manda la reserva de 15 min de siempre.
7. **Sin stock:** si no queda disponible (stock − reservas vivas) en ninguna variante, quien espera ve «Agotado. Puede que vuelva alguna si alguien no paga: te quedas en la cola 15 min más por si acaso». Si las reservas caducan, la admisión sigue. Pasados 15 min sin stock, la cola se cierra: «Agotado es agotado».
8. **Fin de la cola:** cuando no queda nadie esperando y han pasado `queue_minutes` (60 por defecto) desde la apertura, el drop funciona sin cola.

### 3.3 El contador que no miente

**Regla:** se enseña un número de personas solo si (a) sale de una medida, (b) tiene menos de 60 s y (c) es ≥ 2 (un «1» eres tú). Si falla la medida, no se enseña nada (nunca el último número conocido ni un mínimo inventado). El texto dice qué se cuenta.

| Dónde | Qué cuenta | Texto |
|---|---|---|
| Sala de espera | Tickets vivos (base) | «Delante de ti: 37 · Detrás: 112» · «En la sala: 150» |
| Ficha de una pieza de un drop abierto | Pestañas con la ficha abierta en los últimos 60 s | «Tú y 3 personas más tenéis esta pieza abierta ahora.» + `(¿cómo lo contamos?)` |
| Tarjetas del Market y portada | — | Nada (opción 1 de §2.2) |

**Cómo se mide la presencia sin cookies:** la ficha genera un id aleatorio **en memoria** (no en `localStorage` ni cookie, así no se guarda nada en el dispositivo) y manda un latido cada 30 s mientras la pestaña está visible (`visibilitychange`). El servidor guarda `(ámbito, id, visto_en)` y cuenta los de los últimos 60 s. La respuesta del recuento se cachea 10 s.

**Estimación de espera:** solo si ya hay al menos 5 turnos terminados en este drop; sale de la duración media real de esos turnos y se rotula «estimación». Si no, «Sin estimación todavía».

## 4. Pantallas

Ver el prototipo `docs/prototipos/cola-drop.html` (estados: antes de abrir, en la cola, te toca, agotado; y el contador con sus tres casos: dato, dato viejo, menos de 2). Resumen:

```
DROP 02 · SALA DE ESPERA · ABRE 20:00                               (x-mono)
<Pinyon>Nombre del drop</Pinyon>
[estado]  En la cola.
          Delante de ti  37        Detrás  112        En la sala  150      (números grandes, mono)
          Estimación: unos 6 min (media real de 9 turnos).
          No recargues ni cierres la pestaña más de 2 min: pierdes el sitio.
          [¿Cómo funciona la cola?]  (details: sorteo, turnos, llaves, qué cuenta cada número)
```
```
[estado]  Te toca.  Tienes 09:41 para meter algo en la bolsa y empezar a pagar.
          [Ir a las piezas]   [Necesito más tiempo (+5 min)]
          Pago con tarjeta, Link o PayPal. IVA (21 %) incluido. La reserva dura 15 min al pagar.
```
Accesibilidad: región `aria-live="polite"` que se actualiza como mucho cada 15 s y solo cuando cambia algo relevante (posición en tramos, turno, agotado); el reloj del turno no se anuncia cada segundo (texto visible + anuncio a los 2 min); foco al título del nuevo estado cuando llega el turno; lavadora girando solo sin `prefers-reduced-motion`; contraste AA.

## 5. Modelo de datos

Migración nueva. Mismas reglas de siempre (`security definer`, `search_path = ''`, RLS, sin permisos para `anon`/`authenticated`; públicas solo a `service_role`).

```
drops (+ columnas)  queue_enabled boolean default false, queue_batch integer check (> 0),
                    queue_turn_minutes integer default 10, queue_minutes integer default 60
drop_queue          id uuid pk, drop_id uuid references drops, ticket_hash text unique,
                    draw bigint not null (sorteo), early boolean, created_at, last_seen_at,
                    admitted_at, turn_ends_at, extended boolean default false,
                    finished_at, finish text check (finish in ('usado','caducado','salio','agotado')),
                    ip_hash text
                    índices (drop_id, early desc, draw) y (drop_id, created_at)
presence_pings      UNLOGGED · scope text, client uuid, seen_at timestamptz, primary key (scope, client)
```
`presence_pings` es `unlogged` (se pierde si se reinicia la base, que es justo lo que queremos de un dato de 60 s) y se purga en cada recuento (`delete … where seen_at < now() − 5 min`, como mucho una vez por minuto).

| Función | Para | Qué hace |
|---|---|---|
| `queue_join(p_drop uuid, p_ticket_hash text, p_ip_hash text) returns jsonb` | servidor | Crea el ticket si la sala está abierta (freno: 3 tickets vivos por IP y drop). Devuelve el estado |
| `queue_status(p_ticket_hash text) returns jsonb` | servidor | Latido + admisión perezosa con `pg_advisory_xact_lock(hashtext('queue:'||drop))`. `{ state, ahead, behind, total, early_count, turn_ends_at, estimate_s }`; `state ∈ esperando_apertura, en_cola, tu_turno, turno_caducado, agotado, fuera` |
| `queue_extend(p_ticket_hash text) returns jsonb` | servidor | +5 min una vez |
| `queue_leave(p_ticket_hash text)` | servidor | `finish = 'salio'` |
| `queue_gate(p_drop uuid, p_ticket_hash text) returns boolean` | servidor | `true` si el drop no tiene cola, si la cola ya terminó o si el ticket tiene turno activo |
| `queue_mark_used(p_ticket_hash text)` | servidor | Tras `checkout_create` correcto |
| `presence_ping(p_scope text, p_client uuid)` | servidor | Upsert; ignora pings del mismo cliente con menos de 20 s |
| `presence_count(p_scope text) returns jsonb` | servidor | `{ count, measured_at }` |
| `admin_drop_queue_stats(p_drop uuid) returns jsonb` | dueño, tienda | Vivos, admitidos, usados, caducados, turnos medios, picos |
| `admin_drop_queue_config(p_drop uuid, p_data jsonb)` | dueño, tienda | Enciende y ajusta la cola; no se puede tocar con la sala abierta |

**Dónde se aplica la puerta:** en la acción de añadir a la bolsa de las fichas, en `POST /api/bolsa` (la lavandería) y en la acción de checkout. Las tres llaman a `queue_gate` antes de seguir; si no pasa, responden «Este drop tiene cola. Entra en la sala» con enlace. `checkout_create` no cambia.

## 6. Riesgos

| Tipo | Riesgo | Qué se hace |
|---|---|---|
| Legal | Prometer «sorteo» y que no lo sea | Número aleatorio de la base (`gen_random_bytes`), asignado al entrar y secreto hasta la hora; explicado en «¿Cómo funciona?» |
| Legal | Contador engañoso | Regla de §3.3 con test; `watchers()` fuera |
| Legal | Cookie de la cola | Técnicamente necesaria (ticket que el cliente pidió), sin banner; se menciona en la política de cookies |
| Abuso | Muchos tickets por persona o bot | Captcha invisible al entrar, 3 tickets vivos por IP y drop, límite de unidades por cliente en el checkout (Fase F); un ticket no se puede transferir porque vive en una cookie `httpOnly` |
| Abuso | Saltarse la cola llamando a `/api/bolsa` | La puerta está en el servidor (§5), con test por cada entrada |
| Rendimiento | Muchos latidos a la vez | 1 consulta cada 15 s por ticket; con 1.000 personas, ~67 consultas/s cortas. Prueba de carga en la Task 8 del plan; si no aguanta, subir a 20 s |
| Coste | Escrituras de presencia | Solo en fichas de drops abiertos y cada 30 s con la pestaña visible |
| Accesibilidad | Límite de tiempo del turno (WCAG 2.2.1) | Aviso antes de acabar y ampliación de +5 min; anuncios sin bombardear al lector de pantalla |
| Producto | Gente que pierde el sitio por cerrar el móvil | 2 min de gracia y aviso claro desde el principio |

## 7. Cómo se mide

- **Errores en la apertura:** respuestas 5xx y `checkout_create` fallidos por falta de stock en los primeros 15 min (objetivo: 0 errores 5xx).
- **Turnos:** % usados vs caducados; tiempo medio en cola; ampliaciones pedidas.
- **Justicia:** compradores únicos / unidades vendidas (cuanto más cerca de 1, menos acaparamiento); quejas de reventa.
- **Honestidad:** test que falla si se pinta un número sin medida o con medida de más de 60 s; revisión del dueño de los textos de la cola.

## 8. Preguntas abiertas para el dueño

1. ¿Quitamos ya «N personas mirando» de las tarjetas (recomendado) o preferís la broma sin número?
2. ¿Cola en todos los drops o solo en los que esperáis con mucha gente? (Recomendado: decidir por drop.)
3. **Tamaño del turno** (`queue_batch`): propuesta inicial, el doble de las unidades disponibles y como mínimo 10. ¿De acuerdo?
4. ¿Quien tiene llave entra sin cola también el día de apertura, o solo en la fase `llave`?
5. ¿Límite de unidades por cliente y talla en los drops con cola? (`PLAN_ECOMMERCE.md` proponía 2.)
6. ¿Se enseña el contador de presencia en la ficha o solo en la cola?
