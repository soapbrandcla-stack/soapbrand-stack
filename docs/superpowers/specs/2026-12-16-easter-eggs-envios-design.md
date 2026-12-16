# Easter eggs en los envíos («Lo que se coló en la lavadora») · diseño

**Fecha:** 2026-12-16 · **Estado:** propuesta (Fase 2, Bloque 4), pendiente del OK del dueño
**Plan:** [`plans/2026-12-16-easter-eggs-envios.md`](../plans/2026-12-16-easter-eggs-envios.md)
**Depende de:** el bloque **Control** del panel (Taller: `work_orders` y `materials`, ver [back-office](2026-12-15-backoffice-crm-design.md) panel 11) y del bloque **Operación** (Pedidos: estados «preparando» y «enviado»). Para los huevos digitales, de [cuentas de cliente](2026-12-16-cuentas-cliente-design.md).

## 1. Objetivo y para quién

**Para quién:** quien recibe un paquete de SOAPBRXND, y el taller, que lo prepara.

**Objetivo:** que abrir la caja tenga una sorpresa pequeña que cuente la historia de la marca (la lavandería que se come calcetines, el diseñador que odia su trabajo), **con coste por pedido conocido y acotado**, elegida por reglas y no por memoria, y que el taller sepa qué meter en cada caja sin pensar.

**No objetivos:** regalos con valor que haya que anunciar como parte de la oferta, comida o cosas que caduquen, nada que cambie el peso de tramo del envío sin saberlo.

## 2. Opciones

| | A. Siempre lo mismo | **B. Catálogo de sorpresas con reglas y presupuesto (recomendada)** | C. Elegir a mano en cada pedido |
|---|---|---|---|
| Cómo | Una pegatina y una tarjeta en todos | Un catálogo pequeño (físicas y digitales) con coste, stock y reglas; el sistema propone la sorpresa al pasar el pedido a «preparando» y el taller la confirma | El taller decide caja a caja |
| A favor | Sin decisiones | Variedad, nunca la misma a la misma persona, coste medio bajo control, rastro de qué llevó cada pedido | Toque personal máximo |
| En contra | Deja de sorprender a la segunda compra | Hay que montar catálogo y reglas (pequeño) | No escala, no se sabe cuánto cuesta, se repite sin querer |

**Recomendación: B**, con la nota manuscrita como sorpresa que el taller puede **añadir a mano** cuando quiera (la parte de C que vale la pena).

## 3. Catálogo inicial propuesto

Costes y existencias reales: **TODO-MATERIAL** (los pone el dueño en el panel). El coste de las sorpresas que llevan tiempo se calcula con la tarifa de taller de `settings` (`workshop_rate_cents`, hoy 12 €/h → 0,20 € por minuto).

| Sorpresa | Tipo | Coste por unidad | Idea |
|---|---|---|---|
| **Retal del arte** | Física | ~0 € de material (aprovecha recortes) + minutos de cortar: TODO-MATERIAL | Un trozo de la tela o el estampado del arte de la pieza comprada, con etiqueta «Esto sobró. Como yo en las reuniones». Solo si hay retal de ese arte |
| **Calcetín perdido** | Física | TODO-MATERIAL | Un solo calcetín con tarjeta: «La lavadora se comió el otro. Lo siento. No lo siento». Enlaza con los cinco calcetines de la lavandería |
| **Parte de horas impreso** | Física | Impresión: TODO-MATERIAL | El parte de horas de la semana en que se cosió la pieza, firmado |
| **Pegatina del emblema** | Física | TODO-MATERIAL | La básica, la que va si ninguna regla da otra |
| **Nota manuscrita** | Física | Minutos × tarifa (p. ej. 2 min = 0,40 €) | Una queja escrita a mano sobre la pieza; nunca sobre quien la compra |
| **Tarjeta QR** | Digital | Impresión de la tarjeta: TODO-MATERIAL | Código único de un solo uso → `/lavadora/<código>`: desbloquea una piel de Pompa o un sello en «Tu expediente» |
| **Calcetín de oro** (rara) | Digital | Igual que la QR | 1 de cada N pedidos, con existencias limitadas: piel «Calcetín de oro» o, si el dueño quiere, una llave nominal del próximo drop |

## 4. Reglas

Se evalúan en orden al pasar el pedido a «preparando»; la primera que encaja propone la sorpresa y se pueden sumar como mucho **dos** (una física y una digital):

1. **Presupuesto por pedido:** la suma del coste de las sorpresas no pasa de `min(tope fijo, % del margen del pedido)`. Propuesta: tope fijo y porcentaje los fija el dueño (pregunta abierta 1). Si no se conoce el margen de la pieza (`product_costs` vacío), solo el tope fijo.
2. **Nunca la misma** sorpresa física dos veces al mismo cliente (por email, como el CRM).
3. **Primer pedido:** pegatina + tarjeta QR.
4. **Cliente que repite:** retal del arte si hay; si no, calcetín perdido; si no, parte de horas.
5. **Custom entregado:** nota manuscrita (propuesta automática; el taller la puede quitar).
6. **Rara:** «calcetín de oro» con probabilidad 1/N y existencias; si se acaba, desaparece de las reglas.
7. **Sin existencias** de la propuesta → la siguiente que encaje; si nada, pegatina; si no hay pegatinas, nada (y aviso en «lo urgente» del Taller).

El taller ve la propuesta en la orden de trabajo y puede **cambiarla o quitarla** (queda en el registro). La sorpresa **nunca** se anuncia en la ficha ni en el correo del pedido: «Puede que haya algo más en la caja. O no.» como mucho en la página de la marca.

## 5. Flujo

1. Pedido pagado → la operación lo pasa a «preparando» (bloque Operación). En ese momento `admin_eggs_assign(pedido)` propone sorpresas según §4 y las reserva (baja provisional del stock).
2. **Orden de trabajo** del pedido (Taller): sección «Para la caja» con la lista: «Retal de <arte> · Tarjeta QR nº A7F3». Si hay QR, el panel imprime la tarjeta (página imprimible con el código y el texto; sin datos del cliente).
3. El taller marca «Metido en la caja». Al pasar el pedido a «enviado», si no se ha marcado, aviso: «Te falta meter la sorpresa (o quitarla)».
4. **QR:** el cliente entra en `/lavadora/<código>`. Si no tiene sesión, se le pide entrar en su expediente; el código se canjea **solo** si el email de la sesión es el del pedido. Desbloquea la recompensa y se marca como usado. Sin sesión ni cuenta, la página explica qué es sin revelar el premio.
5. Cancelación o reembolso antes de enviar → se liberan las reservas de stock.

## 6. Pantallas

**Taller → Sorpresas** (dueño y taller):
```
SORPRESAS · LO QUE SE COLÓ EN LA LAVADORA
Coste medio por pedido (30 d): 0,00 € · tope: [  ] € · [  ] % del margen
| Sorpresa            | Tipo     | Coste/u  | Stock | Mínimo | Activa | Usadas 30 d |
| Retal del arte      | Física   | TODO-MATERIAL | —  | —      | sí     | —           |
[Añadir sorpresa]   [Reglas]
```
**Orden de trabajo de un pedido** (bloque «Para la caja»):
```
PARA LA CAJA
☐ Retal de <arte>          propuesta por: cliente que repite
☐ Tarjeta QR nº A7F3       [Imprimir tarjeta]
[Cambiar]  [Quitar]  [Añadir nota manuscrita (2 min)]
```
**`/lavadora/<código>`** (tienda):
```
LAVADORA · OBJETO PERDIDO Nº A7F3
Esto estaba en tu caja.
Entra en tu expediente para recogerlo. Solo vale para el email del pedido.   [Entrar]
→ con sesión: «Recogido: piel "Calcetín de oro" para Pompa. Está en el vestidor de la lavandería.»
```
Accesibilidad: la lista «Para la caja» son casillas reales con etiqueta; la tarjeta imprimible tiene el código también en texto (no solo QR) para quien no pueda escanear.

## 7. Modelo de datos

Migración nueva, **después** de la del bloque Control (usa `materials` y `work_orders`; si no existen, el plan se detiene y lo pregunta: no se crean aquí para no pisar ese bloque).

```
eggs              id uuid pk, slug text unique, name text (≤ 80), kind text check (kind in ('fisica','digital')),
                  material_id uuid null references materials (stock y mínimo viven allí),
                  unit_cost_cents int check (>= 0), minutes numeric(5,2) default 0,
                  reward jsonb null (digital: {"type":"piel","ref":"calcetin-oro"} o {"type":"llave"}),
                  rule text check (rule in ('basica','primer_pedido','repite','custom','rara','manual')),
                  rare_one_in int null, active boolean default true, position int
egg_settings      en settings: eggs_cap_cents, eggs_margin_share
order_eggs        id uuid pk, order_id uuid references orders, custom_id uuid null references customs,
                  egg_id uuid references eggs, cost_cents int, proposed_by text (regla o 'taller'),
                  code_hash text unique null (digitales), packed_at, packed_by uuid,
                  redeemed_at, redeemed_email text, removed_at, removed_by uuid
```
| Función | Para | Qué hace |
|---|---|---|
| `admin_eggs()` · `admin_egg_save(p_data jsonb)` | dueño, taller | Catálogo |
| `admin_eggs_assign(p_order uuid) returns jsonb` | dueño, tienda, taller | Propone según §4; idempotente (no duplica si ya hay propuesta viva) |
| `admin_egg_change(p_order_egg uuid, p_egg uuid)` · `admin_egg_remove(p_order_egg uuid)` · `admin_egg_packed(p_order_egg uuid)` | dueño, taller | Ajustes del taller; quedan en `private.audit` |
| `admin_eggs_stats(p_from date, p_to date)` | dueño | Coste medio, usos, canjes |
| `egg_redeem(p_code_hash text, p_email text) returns jsonb` | servidor | Canjea si el email coincide con el del pedido (o el custom); `{ reward }` o `not_yours` / `used` / `unknown` |

El código QR en claro solo existe al generarse (para imprimir); en la base, su hash. El coste de cada sorpresa se copia en `order_eggs.cost_cents` al proponerla, para que Finanzas pueda sumarlo como coste del pedido aunque luego cambie el catálogo.

## 8. Riesgos

| Tipo | Riesgo | Qué se hace |
|---|---|---|
| Legal | Que un regalo anunciado se convierta en parte del contrato | No se promete en la ficha ni en el correo; texto genérico «puede que haya algo más» |
| Legal | La rara con valor (llave o pieza) como sorteo promocional | Recomendado: la rara es solo cosmética; si el dueño quiere llave, que lo revise quien haga los legales (pregunta abierta 3) |
| Legal | Datos personales en la tarjeta | La tarjeta no lleva nombre ni email; el canje comprueba el email en el servidor |
| Coste | Que el coste medio se dispare | Tope por pedido en las reglas; coste medio de 30 días en la pantalla; aviso si pasa del tope |
| Coste | Peso que cambia el tramo del transportista | Las físicas deben ser planas y ligeras; campo de peso opcional en el catálogo cuando haya tarifas por peso (Fase G) |
| Operación | Olvidar meterla | Casilla en la orden de trabajo y aviso al pasar a «enviado» |
| Abuso | Adivinar o compartir códigos | Códigos aleatorios de 8+ caracteres, un solo uso, ligados al email del pedido |
| Accesibilidad | QR sin alternativa | Código en texto en la tarjeta |
| Tono | Que la broma moleste | Las notas se burlan de la pieza y del trabajo; nunca del cliente ni de su cuerpo o su talla |

## 9. Cómo se mide

- **Coste medio por pedido** frente al tope (Finanzas).
- **Canje de QR**: % de tarjetas canjeadas en 30 días.
- **Repetición**: tasa de segundo pedido de quien recibió sorpresa frente a un grupo sin sorpresa (propuesta: 1 de cada 10 primeros pedidos sin QR durante 3 meses; solo si el dueño quiere medirlo así).
- **Menciones**: vídeos de unboxing y menciones en redes, contadas a mano.
- **Olvidos**: pedidos enviados con sorpresa sin marcar como metida.

## 10. Preguntas abiertas para el dueño

1. **Presupuesto:** tope fijo por pedido y % del margen. ¿Cuánto?
2. ¿Qué sorpresas del catálogo te gustan y cuánto cuesta cada una? (TODO-MATERIAL.)
3. ¿La rara puede ser una llave del próximo drop, o solo cosmética (recomendado)?
4. ¿Quieres medir con un grupo sin sorpresa o prefieres que todos la reciban?
5. ¿Las sorpresas también van en los customs, o ahí solo la nota manuscrita?
