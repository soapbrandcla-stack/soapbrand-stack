# Back-office y CRM · diseño cerrado (15/12/2026)

Diseño completo del panel interno de SOAPBRXND antes de tocar código. Canvas con los 15 paneles y el menú:
https://claude.ai/artifact/JPPJR64G7pAAix6vkFm4zr

## Decisiones

- **Sistema:** el mismo Expediente de la tienda (negro `#0a0a0a`, tarjeta `#111111`, línea `#262626`, texto `#e8e6e1`, neón `#ff3a2f`, IBM Plex Sans/Mono, Pinyon solo para nombres de piezas y colecciones).
- **Colores añadidos solo para el panel (pendientes de OK):** verde estado `#7fd1a8` y ámbar aviso `#f2b84b`. El neón queda para lo urgente y la acción principal. Texto secundario `#9a968f` (pasa AA sobre `#111`).
- **Tono:** serio con guiños. Dinero, pagos, envíos y legales siempre claros; el humor va en saludos y estados vacíos.
- **Roles:** Dueño (todo), Tienda (pedidos, market, drops, clientes, customs, contenido; pide reembolsos), Taller (solo Taller y ver pedidos). Acceso con email + código de app (MFA), sesión de 12 h.
- **Sin Bizum** (16/12, PR #16): el canvas lo enseña en Ajustes y en «Cobros por método» de Finanzas, pero el panel no lo muestra. Métodos: tarjeta, Link y PayPal.
- **Escrituras:** siempre por funciones `admin_*` en Supabase (`security definer`, RLS), nunca con la clave de servicio en el navegador. Las funciones se conceden a `authenticated` y cada una comprueba rol de `staff` y sesión **aal2** (segundo factor); `anon` no puede ejecutarlas. Detalle en el [diseño del panel](2026-12-16-panel-crm-design.md), decisión 2.

## Paneles

| # | Panel | Qué resuelve |
|---|---|---|
| 00 | Acceso | Email + código en dos pasos |
| 01 | Inicio | Ventas (7 d / 30 d / 12 m), por preparar, customs, margen, «lo urgente» |
| 02 | Pedidos | Filtros por estado, selección múltiple, etiquetas, exportar |
| 03 | Pedido | Caso «cobrado sin stock» con reembolso confirmado, historial, pago neto |
| 04 | Market y stock | En el Market / agotadas (Archivo) / borradores, stock por talla, margen |
| 05 | Pieza | Fotos, ficha, descripción ácida, variantes, calculadora de coste y margen, vista previa de la tarjeta |
| 06 | Colecciones y drops | Fases automáticas, llaves por lote, aviso a la lista de espera |
| 07 | Customs | Embudo: solicitud → presupuesto → señal → producción → entrega |
| 08 | Custom | Briefing, piezas en taller, presupuesto y cobros, rentabilidad real |
| 09 | Clientes | Segmentos (repiten, VIP, customs, solo lista de espera, dormidos) |
| 10 | Cliente | Ficha 360: actividad, preferencias, consentimientos, notas |
| 11 | Taller | Carga semanal, órdenes de trabajo por fase, materiales mínimos |
| 12 | Finanzas | Cuenta del mes, cobros por método, margen por colección, apartado de impuestos |
| 13 | Contenido web | Textos por sección, microcopy de botones/errores, legales sin bromas |
| 14 | Ajustes | Equipo y roles, métodos de cobro (modo test), envíos, tarifa de taller |

## Datos nuevos que pide el diseño (migración aparte)

- `staff` (usuario, rol, MFA) · `customers` (un email = un cliente; etiquetas, notas, consentimiento, origen) enlazado a `orders` y `waitlist` por email.
- `custom_orders` (fase, tipo de cliente, evento, fechas, confidencial hasta), `custom_items`, `custom_payments` (señal y final), `custom_notes`.
- `work_orders` (origen: pedido / custom / reposición; fase; horas previstas y reales) y `materials` (stock, mínimo, proveedor).
- `product_costs` (materiales, horas, packaging por producto) · `expenses` (gastos fijos) · `settings` (tarifa de taller, envíos).
- `orders`: añadir `tracking_number`, `shipped_at`, `refunded_cents`, `internal_note`.

## Pendiente

- OK a los dos colores de estado.
- Versión móvil (375 px) de Inicio, Pedidos y Taller.
- ~~Recuperar la rama `claude/expediente-fase-1`~~ Resuelto el 16/12: la Fase 1 está fusionada en `main` (PR #1).
