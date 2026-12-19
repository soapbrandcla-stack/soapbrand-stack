-- =============================================================================
-- SOAPBRXND · panel · Finanzas (12)
--   - expenses: gastos (fecha, concepto, categoría, importe con IVA, IVA
--     soportado, proveedor y fijo mensual). Alta, edición y borrado solo por
--     admin_expense_save / admin_expense_delete, con el antes y el después en
--     private.audit.
--   - admin_finance: los HECHOS de un periodo (pedidos cobrados con sus líneas,
--     colección y coste por unidad; customs cobrados con materiales y horas
--     reales fichadas; gastos). Las cuentas (margen, cuenta del mes, cobros por
--     método, IVA del trimestre, margen por colección) se hacen en
--     src/modules/finance/domain.ts y margin.ts: las reglas viven en un solo sitio.
--   - admin_finance_export: lo mismo para el CSV de la gestoría, y queda en el registro.
--   - orders.payment_method: tarjeta (también Apple Pay y Google Pay), Link o
--     PayPal, desde el webhook de Stripe (charge.succeeded). Como el cargo suele
--     llegar antes que el pedido pagado, se guarda antes en
--     stripe_charge_methods (solo servicio) y checkout_confirm_paid lo pasa al
--     pedido. Sin Bizum.
-- Roles (spec general): Finanzas es solo del dueño (aal2 y staff activo).
-- IVA: 21 % incluido en todos los precios (decisión del dueño).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Gastos
-- -----------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  concept text not null check (char_length(concept) between 1 and 160),
  category text not null check (category in ('estudio', 'web', 'software', 'materiales', 'envios', 'otros')),
  total_cents integer not null check (total_cents between 1 and 100000000),
  vat_cents integer not null default 0 check (vat_cents >= 0),
  supplier text check (char_length(supplier) between 1 and 120),
  fixed boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_vat_le_total check (vat_cents <= total_cents)
);
create index expenses_spent_idx on public.expenses (spent_on);
-- Pedidos y customs por día de cobro (Finanzas e Inicio).
create index if not exists orders_paid_at_idx on public.orders (paid_at);
create index if not exists customs_paid_at_idx on public.customs (paid_at) where stage = 'cobrado';

-- -----------------------------------------------------------------------------
-- Método de pago del pedido (lo apunta el webhook de Stripe)
-- -----------------------------------------------------------------------------
alter table public.orders add column payment_method text check (payment_method in ('card', 'link', 'paypal'));

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
-- Lo que el registro guarda de un gasto (antes/después).
create or replace function private.expense_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('spent_on', e.spent_on, 'concept', e.concept, 'category', e.category, 'total_cents', e.total_cents,
    'vat_cents', e.vat_cents, 'supplier', e.supplier, 'fixed', e.fixed)
  from public.expenses e where e.id = p_id
$$;

create or replace function private.expense_row(p_e public.expenses)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_e.id, 'spent_on', to_char(p_e.spent_on, 'YYYY-MM-DD'), 'concept', p_e.concept, 'category', p_e.category,
    'total_cents', p_e.total_cents, 'vat_cents', p_e.vat_cents, 'supplier', p_e.supplier, 'fixed', p_e.fixed)
$$;

-- Periodo [desde, hasta) en días de Madrid: en orden y como mucho 800 días
-- (un año y el anterior, para la comparativa).
create or replace function private.finance_period(p_from date, p_to date)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 800 then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
end;
$$;

create or replace function private.finance_expenses(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.expense_row(e) order by e.spent_on, e.created_at, e.id), '[]'::jsonb)
  from public.expenses e where e.spent_on >= p_from and e.spent_on < p_to
$$;

-- Hechos del periodo. Pedidos: cobrados (no pendientes, caducados ni
-- cancelados) por el día de Madrid en que se cobraron, como las ventas del
-- Inicio; con lo cobrado, lo reembolsado, el método y, por línea, la colección
-- (drop) y el coste por unidad de la pieza (product_costs: el de hoy). Customs:
-- en «cobrado» por su día de cobro, con los materiales de sus piezas y las horas
-- reales en minutos (las de las piezas, que ya suman lo fichado en el Taller,
-- más lo fichado en órdenes del encargo sin pieza). Sin datos personales.
create or replace function private.finance_facts(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rate_cents', private.workshop_rate(),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'paid_on', to_char((o.paid_at at time zone 'Europe/Madrid')::date, 'YYYY-MM-DD'),
        'paid_cents', coalesce(o.paid_amount_cents, 0), 'refunded_cents', o.refunded_cents, 'shipping_cents', o.shipping_cents,
        'method', o.payment_method,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'quantity', l.quantity, 'line_cents', l.line_cents,
            'drop', (select jsonb_build_object('slug', d.slug, 'name', d.name) from public.drops d where d.id = p.drop_id),
            'cost', (select jsonb_build_object('materials_cents', c.materials_cents, 'minutes', c.minutes, 'packaging_cents', c.packaging_cents)
                     from public.product_costs c where c.product_id = p.id))
            order by l.product_name, l.variant_label, l.id)
          from public.order_lines l
          left join public.variants v on v.id = l.variant_id
          left join public.products p on p.id = v.product_id
          where l.order_id = o.id), '[]'::jsonb))
        order by o.paid_at, o.number)
      from public.orders o
      where o.paid_at is not null and o.status not in ('pending', 'expired', 'cancelled')
        and (o.paid_at at time zone 'Europe/Madrid')::date >= p_from and (o.paid_at at time zone 'Europe/Madrid')::date < p_to), '[]'::jsonb),
    'customs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'number', c.number, 'paid_on', to_char((c.paid_at at time zone 'Europe/Madrid')::date, 'YYYY-MM-DD'),
        'quote_cents', coalesce(c.quote_cents, 0),
        'material_cents', (select coalesce(sum(i.material_cents), 0) from public.custom_items i where i.custom_id = c.id),
        'minutes', (select round(coalesce(sum(i.hours_real), 0) * 60)::integer from public.custom_items i where i.custom_id = c.id)
                   + (select coalesce(sum(e.minutes), 0)::integer from public.work_time_entries e
                      join public.work_orders w on w.id = e.work_order_id
                      where w.custom_id = c.id and w.custom_item_id is null))
        order by c.paid_at, c.number)
      from public.customs c
      where c.stage = 'cobrado' and c.paid_at is not null
        and (c.paid_at at time zone 'Europe/Madrid')::date >= p_from and (c.paid_at at time zone 'Europe/Madrid')::date < p_to), '[]'::jsonb),
    'expenses', private.finance_expenses(p_from, p_to))
$$;

-- -----------------------------------------------------------------------------
-- Lecturas (solo el dueño)
-- -----------------------------------------------------------------------------
create or replace function public.admin_finance(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno']);
  perform private.finance_period(p_from, p_to);
  return private.finance_facts(p_from, p_to);
end;
$$;

create or replace function public.admin_expenses(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno']);
  perform private.finance_period(p_from, p_to);
  return private.finance_expenses(p_from, p_to);
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras (solo el dueño, auditadas)
-- -----------------------------------------------------------------------------
-- Alta (p_id nulo) o edición. Valida otra vez lo que valida readExpense en TS.
create or replace function public.admin_expense_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_on date;
  v_concept text;
  v_category text;
  v_total integer;
  v_vat integer;
  v_supplier text;
  v_fixed boolean;
  v_id uuid := p_id;
  v_before jsonb;
begin
  perform private.require_role(array['dueno']);
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'invalid_expense' using errcode = '22023';
  end if;
  begin
    v_on := (p_data ->> 'spent_on')::date;
    v_total := (p_data ->> 'total_cents')::integer;
    v_vat := coalesce((p_data ->> 'vat_cents')::integer, 0);
    v_fixed := coalesce((p_data ->> 'fixed')::boolean, false);
  exception when others then
    raise exception 'invalid_expense' using errcode = '22023';
  end;
  v_concept := btrim(regexp_replace(coalesce(p_data ->> 'concept', ''), '\s+', ' ', 'g'));
  v_category := p_data ->> 'category';
  v_supplier := nullif(btrim(regexp_replace(coalesce(p_data ->> 'supplier', ''), '\s+', ' ', 'g')), '');
  if v_on is null or v_on < date '2000-01-01' or v_on > v_today + 366
     or char_length(v_concept) not between 1 and 160
     or v_category is null or v_category not in ('estudio', 'web', 'software', 'materiales', 'envios', 'otros')
     or v_total is null or v_total not between 1 and 100000000 or v_vat not between 0 and v_total
     or char_length(coalesce(v_supplier, '')) > 120 then
    raise exception 'invalid_expense' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.expenses (spent_on, concept, category, total_cents, vat_cents, supplier, fixed, created_by)
    values (v_on, v_concept, v_category, v_total, v_vat, v_supplier, v_fixed, auth.uid())
    returning id into v_id;
    perform private.log('expense_create', v_id, private.diff(null, private.expense_audit_view(v_id)));
    return v_id;
  end if;
  v_before := private.expense_audit_view(v_id);
  update public.expenses set spent_on = v_on, concept = v_concept, category = v_category, total_cents = v_total, vat_cents = v_vat,
    supplier = v_supplier, fixed = v_fixed, updated_at = now()
  where id = v_id;
  if not found then
    raise exception 'unknown_expense' using errcode = '22023';
  end if;
  perform private.log('expense_save', v_id, private.diff(v_before, private.expense_audit_view(v_id)));
  return v_id;
end;
$$;

create or replace function public.admin_expense_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
begin
  perform private.require_role(array['dueno']);
  v_before := private.expense_audit_view(p_id);
  if v_before is null then
    raise exception 'unknown_expense' using errcode = '22023';
  end if;
  delete from public.expenses where id = p_id;
  perform private.log('expense_delete', p_id, private.diff(v_before, null));
end;
$$;

-- CSV para la gestoría: los hechos del periodo (el CSV lo arma financeCsv en TS)
-- y una línea en el registro con quién, qué periodo y cuántas filas salieron.
create or replace function public.admin_finance_export(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_facts jsonb;
begin
  perform private.require_role(array['dueno']);
  perform private.finance_period(p_from, p_to);
  v_facts := private.finance_facts(p_from, p_to);
  perform private.log('finance_export', null, jsonb_build_object('desde', p_from, 'hasta', p_to,
    'pedidos', jsonb_array_length(v_facts -> 'orders'), 'customs', jsonb_array_length(v_facts -> 'customs'),
    'gastos', jsonb_array_length(v_facts -> 'expenses')));
  return v_facts;
end;
$$;

-- -----------------------------------------------------------------------------
-- Webhook de Stripe: charge.succeeded → método de pago del pedido
-- -----------------------------------------------------------------------------
-- Stripe no garantiza el orden y el cargo suele llegar ANTES que
-- checkout.session.completed (que es quien apunta el payment intent en el
-- pedido). Por eso el método se guarda primero aquí, por payment intent, y pasa
-- al pedido en cuanto el pedido conste como pagado (sea cual sea el orden de
-- llegada). Solo para el servicio: RLS y ningún permiso para anon ni
-- authenticated. Sin datos personales: el id del pago de Stripe y el método.
-- Un cargo que no es de la tienda (enlace de pago, Dashboard) se queda aquí sin
-- pedido y no hace nada más.
create table public.stripe_charge_methods (
  payment_intent text primary key check (char_length(payment_intent) between 1 and 255),
  method text not null check (method in ('card', 'link', 'paypal')),
  event_id text not null,
  created_at timestamptz not null default now()
);
alter table public.stripe_charge_methods enable row level security;
revoke all on public.stripe_charge_methods from anon, authenticated;

-- Copia al pedido (ya bloqueado y pagado) el método guardado para su payment
-- intent, con el antes y el después en el registro, y borra la fila de espera.
create or replace function private.order_apply_charge_method(p_order uuid, p_payment_intent text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_method text;
  v_before text;
begin
  if p_payment_intent is null then
    return false;
  end if;
  delete from public.stripe_charge_methods m where m.payment_intent = p_payment_intent returning m.method into v_method;
  if v_method is null then
    return false;
  end if;
  select o.payment_method into v_before from public.orders o where o.id = p_order;
  if v_before is distinct from v_method then
    update public.orders set payment_method = v_method, updated_at = now() where id = p_order;
    perform private.log('order_payment_method', p_order,
      private.diff(jsonb_build_object('payment_method', v_before), jsonb_build_object('payment_method', v_method)), 'trigger');
  end if;
  return true;
end;
$$;

-- Idempotente por evento (stripe_events). Siempre se marca como procesado y
-- contesta sin error: 'method_saved' (el pedido ya estaba pagado), 'deferred'
-- (aún no hay pedido pagado con ese pago: se aplicará al confirmarse, o nunca si
-- el cargo no es de la tienda), 'duplicate' o 'ignored' (método que no es
-- tarjeta, Link ni PayPal).
-- Carrera con checkout_confirm_paid: las dos bloquean primero el payment intent
-- (pg_advisory_xact_lock), así que la que llega después ve lo que hizo la otra.
create or replace function public.orders_payment_method_from_stripe(p_event_id text, p_payment_intent text, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
begin
  if p_payment_intent is null or char_length(p_payment_intent) not between 1 and 255 then
    return jsonb_build_object('status', 'ignored');
  end if;
  perform pg_advisory_xact_lock(hashtext('stripe_pi:' || p_payment_intent));
  insert into public.stripe_events (id, type) values (p_event_id, 'charge.succeeded') on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if p_method is null or p_method not in ('card', 'link', 'paypal') then
    return jsonb_build_object('status', 'ignored');
  end if;
  insert into public.stripe_charge_methods (payment_intent, method, event_id) values (p_payment_intent, p_method, p_event_id)
  on conflict (payment_intent) do update set method = excluded.method, event_id = excluded.event_id, created_at = now();
  select * into v_order from public.orders o
  where o.stripe_payment_intent = p_payment_intent and o.paid_amount_cents is not null
  for update;
  if not found then
    return jsonb_build_object('status', 'deferred');
  end if;
  update public.stripe_events set order_id = v_order.id where id = p_event_id;
  perform private.order_apply_charge_method(v_order.id, p_payment_intent);
  return jsonb_build_object('status', 'method_saved', 'order_id', v_order.id);
end;
$$;

-- checkout.session.completed: la misma función de 20261216120000_panel_pedidos.sql
-- con dos cambios: bloquea antes el payment intent (ver arriba) y, al apuntar el
-- pago, copia al pedido el método si el cargo llegó antes.
create or replace function public.checkout_confirm_paid(
  p_event_id text, p_session text, p_amount_total integer, p_payment_intent text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_short uuid;
  v_status text;
begin
  if p_payment_intent is not null then
    perform pg_advisory_xact_lock(hashtext('stripe_pi:' || p_payment_intent));
  end if;
  insert into public.stripe_events (id, type) values (p_event_id, 'checkout.session.completed')
  on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;
  select * into v_order from public.orders o where o.stripe_session_id = p_session for update;
  if not found then
    return jsonb_build_object('status', 'unknown_session');
  end if;
  update public.stripe_events set order_id = v_order.id where id = p_event_id;
  -- 'cancelled': el cliente abandonó el pago y volvió a la bolsa, pero la sesión
  -- vieja se pagó igualmente. Se cobra si queda stock; si no, a revisar.
  if v_order.status not in ('pending', 'expired', 'cancelled') then
    return jsonb_build_object('status', v_order.status, 'order_id', v_order.id);
  end if;

  perform 1 from public.variants v
  where v.id in (select l.variant_id from public.order_lines l where l.order_id = v_order.id)
  order by v.id
  for update;

  -- ¿Sigue habiendo stock? (sin contar las reservas de este mismo pedido)
  select l.variant_id into v_short
  from public.order_lines l join public.variants v on v.id = l.variant_id
  where l.order_id = v_order.id and l.quantity > v.stock - private.held(v.id, v_order.id)
  limit 1;

  delete from public.holds where order_id = v_order.id;
  if v_short is not null then
    -- Cobrado sin stock (pagó tras caducar la reserva y otro compró): a revisar y reembolsar.
    v_status := 'needs_attention';
  else
    update public.variants v set stock = v.stock - l.quantity
    from public.order_lines l
    where l.order_id = v_order.id and l.variant_id = v.id;
    v_status := case when p_amount_total = v_order.total_cents then 'paid' else 'needs_attention' end;
  end if;

  update public.orders
  set status = v_status, paid_amount_cents = p_amount_total, stripe_payment_intent = p_payment_intent,
      paid_at = now(), updated_at = now(), stock_taken = v_short is null
  where id = v_order.id;
  perform private.order_apply_charge_method(v_order.id, p_payment_intent);
  return jsonb_build_object('status', v_status, 'order_id', v_order.id);
end;
$$;

-- La fila de un pedido en el panel lleva ahora su método de pago (misma función
-- que en 20261216120000_panel_pedidos.sql con ese único cambio).
create or replace function private.order_row(p_order public.orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_order.id, 'number', p_order.number, 'created_at', p_order.created_at, 'paid_at', p_order.paid_at,
    'status', p_order.status, 'full_name', p_order.full_name, 'email', p_order.email, 'zone', p_order.zone,
    'total_cents', p_order.total_cents, 'refunded_cents', p_order.refunded_cents, 'tracking_number', p_order.tracking_number,
    'refund_requested_at', p_order.refund_requested_at, 'payment_method', p_order.payment_method,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_name', l.product_name, 'variant_label', l.variant_label, 'quantity', l.quantity)
                                        order by l.product_name, l.variant_label)
                       from public.order_lines l where l.order_id = p_order.id), '[]'::jsonb))
$$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS: nada se lee ni se escribe directamente; solo por funciones.
-- -----------------------------------------------------------------------------
alter table public.expenses enable row level security;
revoke all on public.expenses from anon, authenticated;

revoke all on function public.admin_finance(date, date), public.admin_expenses(date, date), public.admin_expense_save(uuid, jsonb),
  public.admin_expense_delete(uuid), public.admin_finance_export(date, date), public.orders_payment_method_from_stripe(text, text, text),
  public.checkout_confirm_paid(text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.admin_finance(date, date), public.admin_expenses(date, date), public.admin_expense_save(uuid, jsonb),
  public.admin_expense_delete(uuid), public.admin_finance_export(date, date)
  to authenticated;
grant execute on function public.orders_payment_method_from_stripe(text, text, text), public.checkout_confirm_paid(text, text, integer, text)
  to service_role;

revoke all on function private.expense_audit_view(uuid), private.expense_row(public.expenses), private.finance_period(date, date),
  private.finance_expenses(date, date), private.finance_facts(date, date), private.order_row(public.orders),
  private.order_apply_charge_method(uuid, text)
  from public, anon, authenticated;
