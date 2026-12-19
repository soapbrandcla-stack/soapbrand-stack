-- =============================================================================
-- SOAPBRXND · panel · Pedidos (02) y Pedido (03)
-- Estados de preparación y envío, historial por pedido, nota interna,
-- reembolsos (registrados desde el panel tras Stripe en modo prueba, o desde
-- el webhook) y exportación auditada. Lecturas: dueño, tienda y taller.
-- Escrituras: dueño y tienda. Registrar un reembolso: solo el dueño.
-- Diseño: canvas «SOAPBRXND · Back-office y CRM», pantallas 02 y 03.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Pedidos: estado «preparing» y columnas del panel
-- -----------------------------------------------------------------------------
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending', 'paid', 'preparing', 'needs_attention', 'expired', 'cancelled', 'shipped', 'delivered', 'refunded'));

alter table public.orders
  add column tracking_number text check (char_length(tracking_number) between 1 and 60),
  add column carrier text check (char_length(carrier) <= 40),
  add column shipped_at timestamptz,
  add column delivered_at timestamptz,
  add column refunded_cents integer not null default 0 check (refunded_cents >= 0),
  add column refund_requested_at timestamptz,
  add column refund_requested_by uuid,
  add column internal_note text check (char_length(internal_note) <= 2000),
  -- ¿Descontó este pedido su pieza del stock? true: sí (checkout_confirm_paid la
  -- restó y aún no ha vuelto); false: no (cobrado sin stock, o ya devuelta);
  -- null: no se sabe (pedidos de antes de esta migración que no estaban «pagados»).
  -- Un reembolso solo devuelve stock con true: nunca se infiere del estado.
  add column stock_taken boolean,
  -- Reembolso pedido a Stripe que aún no ha terminado (pending/requires_action):
  -- lo cierra el webhook (refund.updated) al confirmarse o al fallar.
  add column refund_pending_id text check (refund_pending_id ~ '^[a-z]{2,6}_[A-Za-z0-9_]{1,250}$');
-- Lo que ya existe: «pagado» siempre descontó (checkout_confirm_paid solo da «paid» tras restar el stock).
update public.orders set stock_taken = true where status = 'paid';
-- Nunca se devuelve más de lo cobrado.
alter table public.orders add constraint orders_refund_le_paid check (refunded_cents <= coalesce(paid_amount_cents, 0));
create index orders_status_idx on public.orders (status, created_at desc);
create index orders_payment_intent_idx on public.orders (stripe_payment_intent);

-- Historial del pedido (desde ahora; lo anterior se deduce al leer de created_at y paid_at).
create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('estado', 'envio', 'nota', 'reembolso', 'revisar')),
  body text not null check (char_length(body) between 1 and 2000),
  actor uuid
);
create index order_events_idx on public.order_events (order_id, at);

-- Reembolsos de Stripe: uno por id de reembolso (idempotente, venga del panel o del webhook).
create table public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  stripe_refund_id text not null unique check (stripe_refund_id ~ '^[a-z]{2,6}_[A-Za-z0-9_]{1,250}$'),
  amount_cents integer not null check (amount_cents > 0),
  origin text not null check (origin in ('panel', 'stripe')),
  actor uuid,
  created_at timestamptz not null default now()
);
create index order_refunds_order_idx on public.order_refunds (order_id);

-- Reembolsos que Stripe ha dado por fallidos o cancelados (uno por id). Sirve para
-- no reabrir un re_… que ya falló (Stripe repite la respuesta guardada para la misma
-- clave de idempotencia) y para que el siguiente intento use una clave nueva.
create table public.order_refund_failures (
  stripe_refund_id text primary key check (stripe_refund_id ~ '^[a-z]{2,6}_[A-Za-z0-9_]{1,250}$'),
  order_id uuid not null references public.orders (id),
  status text not null check (status in ('failed', 'canceled')),
  created_at timestamptz not null default now()
);
create index order_refund_failures_order_idx on public.order_refund_failures (order_id);
create index order_refunds_at_idx on public.order_refunds (created_at);

-- checkout.session.completed: la misma función de 20261115120000_tienda.sql con
-- un solo cambio, apuntar en stock_taken si este pedido descontó su pieza.
create or replace function public.checkout_confirm_paid(
  p_event_id text, p_session text, p_amount_total integer, p_payment_intent text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_short uuid;
  v_status text;
begin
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
  return jsonb_build_object('status', v_status, 'order_id', v_order.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
create or replace function private.order_event(p_order uuid, p_kind text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.order_events (order_id, kind, body, actor) values (p_order, p_kind, left(p_body, 2000), auth.uid())
$$;

-- Lo que el registro guarda de un pedido (antes/después).
create or replace function private.order_audit_view(p_order uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', o.status, 'tracking_number', o.tracking_number, 'carrier', o.carrier,
    'refunded_cents', o.refunded_cents, 'refund_requested', o.refund_requested_at is not null, 'internal_note', o.internal_note,
    'stock_taken', o.stock_taken, 'refund_pending_id', o.refund_pending_id)
  from public.orders o where o.id = p_order
$$;

-- Mismas reglas que canMoveOrder() en src/modules/orders/domain.ts. Devuelve el
-- código de error o null si se puede.
create or replace function private.order_move_error(p_from text, p_to text, p_tracking text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_to is null or p_to not in ('pending', 'paid', 'preparing', 'needs_attention', 'expired', 'cancelled', 'shipped', 'delivered', 'refunded') then 'invalid_status'
    when p_to = p_from then null
    when p_to = 'refunded' then 'refund_only'
    when not ((p_from = 'paid' and p_to = 'preparing') or (p_from = 'preparing' and p_to = 'shipped')
              or (p_from = 'shipped' and p_to = 'delivered') or (p_from = 'needs_attention' and p_to = 'preparing')) then 'invalid_transition'
    when p_to = 'shipped' and coalesce(btrim(p_tracking), '') = '' then 'tracking_required'
  end
$$;

-- Filtro de la lista (estado y búsqueda) en un solo sitio: lista, conteos y exportar.
-- Búsqueda sin comodines (strpos): nº con o sin «#», email, nombre o SKU/pieza.
create or replace function private.order_matches(p_order public.orders, p_query text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(btrim(p_query), '') = ''
    or p_order.number::text = ltrim(btrim(p_query), '#')
    or strpos(lower(p_order.email), lower(btrim(p_query))) > 0
    or strpos(lower(p_order.full_name), lower(btrim(p_query))) > 0
    or exists (select 1 from public.order_lines l where l.order_id = p_order.id
               and (strpos(lower(l.sku), lower(btrim(p_query))) > 0 or strpos(lower(l.product_name), lower(btrim(p_query))) > 0))
$$;

create or replace function private.order_in_tab(p_status text, p_tab text)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_tab is null or p_tab = '' or p_tab = 'todos' then p_status not in ('pending', 'expired', 'cancelled')
    when p_tab = 'sin-pagar' then p_status in ('pending', 'expired', 'cancelled')
    else p_status = p_tab
  end
$$;

create or replace function private.order_row(p_order public.orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_order.id, 'number', p_order.number, 'created_at', p_order.created_at, 'paid_at', p_order.paid_at,
    'status', p_order.status, 'full_name', p_order.full_name, 'email', p_order.email, 'zone', p_order.zone,
    'total_cents', p_order.total_cents, 'refunded_cents', p_order.refunded_cents, 'tracking_number', p_order.tracking_number,
    'refund_requested_at', p_order.refund_requested_at,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_name', l.product_name, 'variant_label', l.variant_label, 'quantity', l.quantity)
                                        order by l.product_name, l.variant_label)
                       from public.order_lines l where l.order_id = p_order.id), '[]'::jsonb))
$$;

-- Importe para los textos del historial: «78,00 €».
create or replace function private.order_euros(p_cents integer)
returns text language sql immutable set search_path = '' as $$
  select replace(to_char(p_cents / 100.0, 'FM999999990.00'), '.', ',') || ' €'
$$;

-- Aplica un reembolso ya hecho en Stripe (bloquear el pedido antes). Devuelve
-- 'recorded', 'duplicate', 'not_refundable' o 'invalid_refund'; no lanza, para
-- que el webhook pueda decidir.
-- Stock: solo vuelve al Market si el reembolso es TOTAL, el pedido no ha salido
-- y consta que ESTE pedido descontó la pieza (stock_taken, que apunta
-- checkout_confirm_paid). Nunca se deduce del estado: un «cobrado sin stock»
-- que luego pasa a «preparando» no descontó nada y devolverla vendería dos
-- veces una pieza única. Si no consta, no se toca y queda para revisar.
create or replace function private.apply_refund(p_order uuid, p_amount integer, p_refund_id text, p_origin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_before jsonb;
  v_total integer;
  v_full boolean;
  v_units integer;
begin
  if exists (select 1 from public.order_refunds where stripe_refund_id = p_refund_id) then
    return 'duplicate';
  end if;
  select * into v_o from public.orders where id = p_order;
  if not found or v_o.status not in ('paid', 'preparing', 'needs_attention', 'shipped', 'delivered') or v_o.paid_amount_cents is null then
    return 'not_refundable';
  end if;
  if p_amount is null or p_amount <= 0 or v_o.refunded_cents + p_amount > v_o.paid_amount_cents
     or coalesce(p_refund_id, '') !~ '^[a-z]{2,6}_[A-Za-z0-9_]{1,250}$' then
    return 'invalid_refund';
  end if;
  v_before := private.order_audit_view(p_order);
  v_total := v_o.refunded_cents + p_amount;
  v_full := v_total = v_o.paid_amount_cents;
  insert into public.order_refunds (order_id, stripe_refund_id, amount_cents, origin, actor)
  values (p_order, p_refund_id, p_amount, p_origin, auth.uid());
  update public.orders set refunded_cents = v_total, status = case when v_full then 'refunded' else status end, updated_at = now(),
    refund_pending_id = case when refund_pending_id = p_refund_id then null else refund_pending_id end
  where id = p_order;
  perform private.order_event(p_order, 'reembolso',
    'Reembolso de ' || private.order_euros(p_amount) || ' registrado' || case when p_origin = 'stripe' then ' desde Stripe' else '' end
    || ' (' || p_refund_id || ').' || case when v_full then ' Estado: reembolsado.' else ' Reembolso parcial.' end);

  if v_full and v_o.shipped_at is null and v_o.stock_taken is true
     and v_o.status in ('paid', 'preparing', 'needs_attention') then
    update public.variants v set stock = v.stock + l.quantity
    from public.order_lines l where l.order_id = p_order and l.variant_id = v.id;
    update public.orders set stock_taken = false where id = p_order;
    select coalesce(sum(quantity), 0) into v_units from public.order_lines where order_id = p_order;
    perform private.order_event(p_order, 'reembolso', 'Stock devuelto: ' || v_units || ' ud. vuelven al Market.');
  elsif v_full and v_o.shipped_at is null and v_o.stock_taken is false then
    perform private.order_event(p_order, 'revisar', 'Stock sin tocar: este pedido se cobró sin stock y no descontó ninguna pieza.');
  elsif v_full and v_o.shipped_at is null then
    perform private.order_event(p_order, 'revisar', 'Stock sin tocar: no consta si este pedido descontó la pieza. Revísalo a mano.');
  elsif v_full then
    perform private.order_event(p_order, 'revisar', 'La pieza ya salió: el stock no cambia hasta que vuelva.');
  else
    perform private.order_event(p_order, 'revisar', 'Reembolso parcial: el stock no cambia.');
  end if;
  perform private.log('order_refund', p_order,
    private.diff(v_before, private.order_audit_view(p_order)) || jsonb_build_object('importe_cents', p_amount, 'stripe_refund_id', p_refund_id),
    case when p_origin = 'stripe' then 'trigger' else 'panel' end);
  return 'recorded';
end;
$$;

-- Un reembolso que Stripe aún no ha terminado (pending/requires_action) o que no
-- ha hecho (failed/canceled). No cambia el estado ni los importes del pedido:
-- deja constancia en el historial y el registro. Devuelve 'pending', 'failed',
-- 'duplicate', 'already_failed' (un pending de un re_… que ya falló) o 'invalid_refund'; no lanza.
create or replace function private.refund_not_done(p_order uuid, p_amount integer, p_refund_id text, p_status text, p_origin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_before jsonb;
  v_amount text := private.order_euros(coalesce(p_amount, 0));
begin
  if coalesce(p_refund_id, '') !~ '^[a-z]{2,6}_[A-Za-z0-9_]{1,250}$' or p_amount is null or p_amount <= 0
     or p_status is null or p_status not in ('pending', 'requires_action', 'failed', 'canceled') then
    return 'invalid_refund';
  end if;
  select * into v_o from public.orders where id = p_order;
  if not found then
    return 'invalid_refund';
  end if;
  v_before := private.order_audit_view(p_order);
  if p_status in ('pending', 'requires_action') then
    -- Un re_… que ya falló o se canceló no se reabre (Stripe puede repetir su respuesta antigua).
    if exists (select 1 from public.order_refund_failures where stripe_refund_id = p_refund_id) then
      return 'already_failed';
    end if;
    if v_o.refund_pending_id is not distinct from p_refund_id
       or exists (select 1 from public.order_refunds where stripe_refund_id = p_refund_id) then
      return 'duplicate';
    end if;
    update public.orders set refund_pending_id = p_refund_id, updated_at = now() where id = p_order;
    perform private.order_event(p_order, 'reembolso',
      'Reembolso en curso en Stripe (' || p_refund_id || '): ' || v_amount || '. Se apuntará cuando Stripe lo confirme.');
    perform private.log('order_refund_pending', p_order,
      private.diff(v_before, private.order_audit_view(p_order)) || jsonb_build_object('importe_cents', p_amount, 'stripe_refund_id', p_refund_id, 'estado', p_status),
      case when p_origin = 'stripe' then 'trigger' else 'panel' end);
    return 'pending';
  end if;

  -- failed / canceled: una sola vez por reembolso.
  insert into public.order_refund_failures (stripe_refund_id, order_id, status) values (p_refund_id, p_order, p_status)
    on conflict (stripe_refund_id) do nothing;
  if not found then
    return 'duplicate';
  end if;
  update public.orders set refund_pending_id = null, updated_at = now() where id = p_order and refund_pending_id = p_refund_id;
  if exists (select 1 from public.order_refunds where stripe_refund_id = p_refund_id) then
    perform private.order_event(p_order, 'revisar', 'Stripe dice que el reembolso (' || p_refund_id || ') de ' || v_amount
      || ' ha fallado después de apuntarlo: el dinero no ha vuelto al cliente. Revísalo en Stripe; el pedido no se ha cambiado.');
  else
    perform private.order_event(p_order, 'revisar', 'Stripe no ha hecho el reembolso (' || p_refund_id || ') de ' || v_amount
      || ' (' || p_status || '). El pedido sigue como estaba.');
  end if;
  perform private.log('order_refund_failed', p_order,
    private.diff(v_before, private.order_audit_view(p_order)) || jsonb_build_object('importe_cents', p_amount, 'stripe_refund_id', p_refund_id, 'estado', p_status),
    case when p_origin = 'stripe' then 'trigger' else 'panel' end);
  return 'failed';
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecturas del panel (dueño, tienda y taller)
-- -----------------------------------------------------------------------------
create or replace function public.admin_orders(p_status text default null, p_query text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
begin
  perform private.require_role(array['dueno', 'tienda', 'taller']);
  if char_length(coalesce(p_query, '')) > 120 then
    raise exception 'invalid_query' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(private.order_row(x) order by x.created_at desc)
      from (select o.* from public.orders o
            where private.order_in_tab(o.status, p_status) and private.order_matches(o, p_query)
            order by o.created_at desc limit 300) x), '[]'::jsonb),
    'counts', (
      select jsonb_build_object(
        'todos', count(*) filter (where o.status not in ('pending', 'expired', 'cancelled')),
        'paid', count(*) filter (where o.status = 'paid'),
        'preparing', count(*) filter (where o.status = 'preparing'),
        'needs_attention', count(*) filter (where o.status = 'needs_attention'),
        'shipped', count(*) filter (where o.status = 'shipped'),
        'delivered', count(*) filter (where o.status = 'delivered'),
        'refunded', count(*) filter (where o.status = 'refunded'),
        'sin-pagar', count(*) filter (where o.status in ('pending', 'expired', 'cancelled')))
      from public.orders o where private.order_matches(o, p_query)),
    'kpis', jsonb_build_object(
      'live_holds', (select count(*) from public.orders o where o.status = 'pending' and o.reserved_until > now()),
      'ship_avg_days', (select round((avg(extract(epoch from o.shipped_at - o.paid_at)) / 86400)::numeric, 1)
                        from public.orders o where o.shipped_at is not null and o.paid_at is not null
                          and o.shipped_at > now() - interval '90 days'),
      'refunds_month_count', (select count(*) from public.order_refunds r where r.created_at >= v_month),
      'refunds_month_cents', (select coalesce(sum(r.amount_cents), 0) from public.order_refunds r where r.created_at >= v_month))
  );
end;
$$;

create or replace function public.admin_order(p_number bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_o public.orders;
begin
  perform private.require_role(array['dueno', 'tienda', 'taller']);
  select * into v_o from public.orders where number = p_number;
  if not found then
    return null;
  end if;
  return private.order_row(v_o) || jsonb_build_object(
    'phone', v_o.phone, 'address', v_o.address, 'items_cents', v_o.items_cents, 'shipping_cents', v_o.shipping_cents,
    'paid_amount_cents', v_o.paid_amount_cents, 'stripe_payment_intent', v_o.stripe_payment_intent,
    'carrier', v_o.carrier, 'shipped_at', v_o.shipped_at, 'delivered_at', v_o.delivered_at,
    'stock_taken', v_o.stock_taken, 'refund_pending_id', v_o.refund_pending_id,
    'refund_failures', (select count(*) from public.order_refund_failures f where f.order_id = v_o.id),
    'refund_requested_by', (select s.name from public.staff s where s.user_id = v_o.refund_requested_by),
    'internal_note', v_o.internal_note,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sku', l.sku, 'product_name', l.product_name, 'variant_label', l.variant_label, 'quantity', l.quantity,
        'unit_cents', l.unit_cents, 'line_cents', l.line_cents,
        'image_url', i.url, 'image_alt', i.alt) order by l.product_name, l.variant_label)
      from public.order_lines l
      join public.variants v on v.id = l.variant_id
      left join lateral (select pi.url, pi.alt from public.product_images pi where pi.product_id = v.product_id
                         order by pi.position, pi.id limit 1) i on true
      where l.order_id = v_o.id), '[]'::jsonb),
    'customer', (select jsonb_build_object('id', c.id, 'name', c.name, 'email', c.email, 'anonymized', c.anonymized_at is not null,
                   -- Qué pedido es de esta persona (1.º, 2.º…), contando solo los pagados.
                   'nth', (select count(*) from public.orders o where lower(btrim(o.email)) = c.email
                                    and o.status in ('paid', 'preparing', 'needs_attention', 'shipped', 'delivered', 'refunded')
                                    and o.created_at <= v_o.created_at),
                   'waitlist_count', (select count(*) from public.waitlist w where lower(btrim(w.email)) = c.email))
                 from public.customers c where c.email = lower(btrim(v_o.email))),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'stripe_refund_id', r.stripe_refund_id, 'amount_cents', r.amount_cents,
                                                             'origin', r.origin, 'created_at', r.created_at) order by r.created_at)
                         from public.order_refunds r where r.order_id = v_o.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'body', e.body,
                                                            'actor', (select s.name from public.staff s where s.user_id = e.actor)) order by e.at, e.id)  -- id creciente: mismo instante, orden de escritura
                        from public.order_events e where e.order_id = v_o.id), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras del panel (dueño y tienda)
-- -----------------------------------------------------------------------------
-- Devuelve true si el pedido ha cambiado de estado (false si ya estaba así).
create or replace function private.order_set_status(p_id uuid, p_status text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_err text;
  v_before jsonb;
begin
  select * into v_o from public.orders where id = p_id for update;
  if not found then
    raise exception 'unknown_order' using errcode = '22023';
  end if;
  v_err := private.order_move_error(v_o.status, p_status, v_o.tracking_number);
  if v_err is not null then
    raise exception '%', v_err using errcode = '22023', detail = v_o.number::text;
  end if;
  if p_status = v_o.status then
    return false;
  end if;
  v_before := private.order_audit_view(p_id);
  update public.orders set status = p_status,
    shipped_at = case when p_status = 'shipped' then now() else shipped_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    updated_at = now()
  where id = p_id;
  perform private.order_event(p_id, 'estado', case p_status
    when 'preparing' then 'Pasa a «preparando».'
    when 'shipped' then 'Enviado' || coalesce(' con ' || v_o.carrier, '') || '. Seguimiento: ' || v_o.tracking_number || '.'
    when 'delivered' then 'Entregado.'
    else 'Pasa a «' || p_status || '».' end);
  perform private.log('order_status', p_id, private.diff(v_before, private.order_audit_view(p_id)));
  return true;
end;
$$;

create or replace function public.admin_order_set_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform private.order_set_status(p_id, p_status);
end;
$$;

-- «Marcar como enviados» con selección múltiple: o todos o ninguno. Devuelve
-- cuántos han cambiado (los que ya estaban enviados no cuentan).
create or replace function public.admin_orders_mark_shipped(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_ids is null or cardinality(p_ids) not between 1 and 100 then
    raise exception 'invalid_selection' using errcode = '22023';
  end if;
  -- Bloqueo en orden fijo, y luego cada uno con la misma regla que uno solo.
  perform 1 from public.orders where id = any (p_ids) order by id for update;
  for v_id in select distinct x from unnest(p_ids) x order by 1 loop
    if private.order_set_status(v_id, 'shipped') then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

create or replace function public.admin_order_tracking(p_id uuid, p_tracking text, p_carrier text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_tracking text := btrim(coalesce(p_tracking, ''));
  v_carrier text := nullif(btrim(coalesce(p_carrier, '')), '');
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_o from public.orders where id = p_id for update;
  if not found then
    raise exception 'unknown_order' using errcode = '22023';
  end if;
  if v_tracking !~ '^[A-Za-z0-9][A-Za-z0-9 ./-]{0,59}$' or char_length(coalesce(v_carrier, '')) > 40 then
    raise exception 'invalid_tracking' using errcode = '22023';
  end if;
  if v_o.status not in ('paid', 'preparing', 'needs_attention', 'shipped') then
    raise exception 'invalid_transition' using errcode = '22023';
  end if;
  if v_o.tracking_number is not distinct from v_tracking and v_o.carrier is not distinct from v_carrier then
    return;
  end if;
  v_before := private.order_audit_view(p_id);
  update public.orders set tracking_number = v_tracking, carrier = v_carrier, updated_at = now() where id = p_id;
  perform private.order_event(p_id, 'envio', 'Nº de seguimiento: ' || v_tracking || coalesce(' (' || v_carrier || ')', '') || '.');
  perform private.log('order_tracking', p_id, private.diff(v_before, private.order_audit_view(p_id)));
end;
$$;

create or replace function public.admin_order_note(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if char_length(coalesce(v_note, '')) > 2000 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  perform 1 from public.orders where id = p_id for update;
  if not found then
    raise exception 'unknown_order' using errcode = '22023';
  end if;
  v_before := private.order_audit_view(p_id);
  update public.orders set internal_note = v_note, updated_at = now() where id = p_id and internal_note is distinct from v_note;
  if found then
    perform private.order_event(p_id, 'nota', case when v_note is null then 'Nota interna borrada.' else 'Nota interna actualizada.' end);
    perform private.log('order_note', p_id, private.diff(v_before, private.order_audit_view(p_id)));
  end if;
end;
$$;

-- La tienda (y el dueño) piden el reembolso; lo ejecuta el dueño.
create or replace function public.admin_order_refund_request(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_o from public.orders where id = p_id for update;
  if not found then
    raise exception 'unknown_order' using errcode = '22023';
  end if;
  if v_o.status not in ('paid', 'preparing', 'needs_attention', 'shipped', 'delivered')
     or v_o.paid_amount_cents is null or v_o.refunded_cents >= v_o.paid_amount_cents then
    raise exception 'not_refundable' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) > 300 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  if v_o.refund_requested_at is not null then
    return;
  end if;
  v_before := private.order_audit_view(p_id);
  update public.orders set refund_requested_at = now(), refund_requested_by = auth.uid(), updated_at = now() where id = p_id;
  perform private.order_event(p_id, 'reembolso', 'Reembolso pedido' || coalesce(': ' || v_reason, '.'));
  perform private.log('order_refund_request', p_id,
    private.diff(v_before, private.order_audit_view(p_id)) || jsonb_build_object('motivo', v_reason is not null));
end;
$$;

-- Apunta lo que Stripe ha contestado al reembolso pedido desde el panel (lo
-- llama la acción tras stripe.refunds.create). «succeeded»: reembolso hecho,
-- idempotente por id. «pending»/«requires_action»: en curso, lo cierra el
-- webhook. «failed»/«canceled»: queda para revisar y el pedido no cambia.
-- Solo el dueño.
create or replace function public.admin_order_refund_record(p_id uuid, p_amount_cents integer, p_refund_id text,
                                                            p_status text default 'succeeded')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_r text;
begin
  perform private.require_role(array['dueno']);
  perform 1 from public.orders where id = p_id for update;
  if not found then
    raise exception 'unknown_order' using errcode = '22023';
  end if;
  v_r := case when coalesce(p_status, 'succeeded') = 'succeeded' then private.apply_refund(p_id, p_amount_cents, p_refund_id, 'panel')
              else private.refund_not_done(p_id, p_amount_cents, p_refund_id, p_status, 'panel') end;
  if v_r in ('not_refundable', 'invalid_refund') then
    raise exception '%', v_r using errcode = '22023';
  end if;
  return (select jsonb_build_object('status', v_r, 'order_status', o.status, 'refunded_cents', o.refunded_cents)
          from public.orders o where o.id = p_id);
end;
$$;

-- Exportar datos personales (CSV) o imprimir etiquetas: dueño y tienda, y queda en el registro.
create or replace function public.admin_orders_export(p_ids uuid[] default null, p_status text default null, p_query text default null,
                                                      p_purpose text default 'csv')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_purpose is null or p_purpose not in ('csv', 'etiquetas') or cardinality(p_ids) > 300 or char_length(coalesce(p_query, '')) > 120 then
    raise exception 'invalid_export' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'number', o.number, 'created_at', o.created_at, 'status', o.status, 'full_name', o.full_name, 'email', o.email,
      'phone', o.phone, 'address', o.address, 'zone', o.zone, 'total_cents', o.total_cents, 'refunded_cents', o.refunded_cents,
      'tracking_number', o.tracking_number, 'carrier', o.carrier,
      'lines', coalesce((select jsonb_agg(jsonb_build_object('product_name', l.product_name, 'variant_label', l.variant_label, 'quantity', l.quantity)
                                          order by l.product_name, l.variant_label)
                         from public.order_lines l where l.order_id = o.id), '[]'::jsonb))
    order by o.created_at desc), '[]'::jsonb)
  into v_rows
  from (select * from public.orders o
        where case when p_ids is not null then o.id = any (p_ids)
                   else private.order_in_tab(o.status, p_status) and private.order_matches(o, p_query)
                        -- Etiquetas sin selección: solo lo que está por enviar (minimización de datos).
                        and (p_purpose <> 'etiquetas' or o.status in ('paid', 'preparing')) end
        order by o.created_at desc limit 2000) o;
  -- Qué pedidos salieron (los números, no los datos): para contestar «¿quién sacó mis datos?».
  perform private.log('orders_export', null, jsonb_build_object('para', p_purpose, 'pedidos', jsonb_array_length(v_rows),
    'numeros', coalesce((select jsonb_agg(r -> 'number') from jsonb_array_elements(v_rows) r), '[]'::jsonb),
    'estado', p_status, 'busqueda', p_query is not null and btrim(p_query) <> '', 'seleccion', p_ids is not null));
  return v_rows;
end;
$$;

-- -----------------------------------------------------------------------------
-- Webhook de Stripe: refund.created / refund.updated / charge.refunded
-- Idempotente por evento (stripe_events) y por reembolso (order_refunds). Un
-- reembolso hecho desde el panel que luego llega por el webhook no cuenta dos veces.
-- -----------------------------------------------------------------------------
create or replace function public.orders_refund_from_stripe(p_event_id text, p_type text, p_payment_intent text, p_refunds jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_r jsonb;
  v_res text;
  v_status text;
  v_done jsonb := '[]'::jsonb;
begin
  -- Primero el pedido: si aún no hay pedido pagado con ese pago (Stripe no
  -- garantiza el orden y el reembolso puede llegar antes que el cobro), el evento
  -- NO se marca como procesado; el webhook contesta con error y Stripe reintenta.
  select * into v_order from public.orders o where o.stripe_payment_intent = p_payment_intent for update;
  if not found or v_order.paid_amount_cents is null then
    return jsonb_build_object('status', 'unknown_payment');
  end if;
  insert into public.stripe_events (id, type, order_id) values (p_event_id, p_type, v_order.id) on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;
  for v_r in select * from jsonb_array_elements(coalesce(p_refunds, '[]'::jsonb)) loop
    v_status := coalesce(v_r ->> 'status', 'succeeded');
    if v_status = 'succeeded' then
      v_res := private.apply_refund(v_order.id, (v_r ->> 'amount')::integer, v_r ->> 'id', 'stripe');
      if v_res in ('not_refundable', 'invalid_refund') then
        -- No se pierde en silencio: queda en el historial del pedido para revisarlo.
        perform private.order_event(v_order.id, 'revisar', 'Stripe avisa de un reembolso (' || coalesce(v_r ->> 'id', '?') || ') de '
          || private.order_euros(coalesce((v_r ->> 'amount')::integer, 0))
          || ' que no cuadra con este pedido (ya reembolsado o más de lo cobrado). Revísalo en Stripe.');
      end if;
    else
      v_res := private.refund_not_done(v_order.id, (v_r ->> 'amount')::integer, v_r ->> 'id', v_status, 'stripe');
    end if;
    v_done := v_done || jsonb_build_object('id', v_r ->> 'id', 'result', v_res);
  end loop;
  -- 'status' nunca es un estado de pedido: el webhook solo manda correos con 'paid'/'needs_attention'.
  return jsonb_build_object('status', 'refund_seen', 'order_status', (select status from public.orders where id = v_order.id),
                            'order_id', v_order.id, 'refunds', v_done);
end;
$$;

-- -----------------------------------------------------------------------------
-- CRM: «preparando» cuenta como compra, y lo reembolsado no cuenta como gastado
-- (misma función que en 20261216090000_panel_crm.sql con esos dos cambios).
-- -----------------------------------------------------------------------------
create or replace function private.customer_facts(p_customer public.customers)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_customer.id, 'email', p_customer.email, 'name', p_customer.name, 'phone', p_customer.phone,
    'city', p_customer.city, 'kind', p_customer.kind, 'tags', to_jsonb(p_customer.tags),
    'marketing_consent', p_customer.marketing_consent, 'consent_at', p_customer.consent_at,
    'source', p_customer.source, 'created_at', p_customer.created_at, 'anonymized', p_customer.anonymized_at is not null,
    'orders_count', (select count(*) from public.orders o
                     where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'preparing', 'shipped', 'delivered')),
    'spent_cents', (select coalesce(sum(o.total_cents - o.refunded_cents), 0) from public.orders o
                    where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'preparing', 'shipped', 'delivered'))
                 + (select coalesce(sum(c.quote_cents), 0) from public.customs c
                    where c.customer_id = p_customer.id and c.stage = 'cobrado'),
    'last_order_at', (select max(o.created_at) from public.orders o
                      where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'preparing', 'shipped', 'delivered')),
    'customs_count', (select count(*) from public.customs c where c.customer_id = p_customer.id),
    'customs_open', (select count(*) from public.customs c
                     where c.customer_id = p_customer.id and c.stage not in ('cobrado', 'perdido')),
    'waitlist_count', (select count(*) from public.waitlist w where lower(btrim(w.email)) = p_customer.email),
    'last_contact_at', greatest(
      (select max(o.created_at) from public.orders o where lower(btrim(o.email)) = p_customer.email),
      (select max(c.updated_at) from public.customs c where c.customer_id = p_customer.id),
      (select max(w.created_at) from public.waitlist w where lower(btrim(w.email)) = p_customer.email),
      (select max(n.created_at) from public.customer_notes n where n.customer_id = p_customer.id),
      p_customer.created_at)
  )
$$;

-- Cada pedido pagado aparece en el CRM: la misma función de
-- 20261216090000_panel_crm.sql, ahora sabiendo que «preparando» ya es un pedido
-- pagado. Sin esto, «preparando → enviado» contaba como primera compra y volvía
-- a tocar la ficha (y rellenaba un teléfono o ciudad que el equipo había vaciado).
create or replace function private.customers_from_order()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('paid', 'preparing', 'needs_attention', 'shipped', 'delivered')
     and (tg_op = 'INSERT' or old.status not in ('paid', 'preparing', 'needs_attention', 'shipped', 'delivered')) then
    perform private.touch_customer(new.email, new.full_name, new.phone, new.address ->> 'city', 'tienda', 'trigger');
  end if;
  return new;
end;
$$;

-- Derecho de supresión: cuando admin_crm_customer_forget anonimiza un pedido,
-- también se van su nota interna, su nº de seguimiento (con él se consulta la
-- entrega en la web del transportista), el texto libre de su historial y los
-- valores del registro de cambios de ese pedido (se quedan importes, fechas y estados).
create or replace function private.orders_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email like '%@anonimo.invalid' and old.email not like '%@anonimo.invalid' then
    new.internal_note := null;
    new.refund_requested_by := null;
    new.tracking_number := null;
    update public.order_events set body = 'Nº de seguimiento borrado (derecho de supresión).' where order_id = new.id and kind = 'envio';
    update public.order_events set body = 'Enviado (seguimiento borrado por derecho de supresión).'
      where order_id = new.id and kind = 'estado' and body like 'Enviado%Seguimiento:%';
    update public.order_events set body = 'Contenido borrado (derecho de supresión).' where order_id = new.id and kind in ('nota', 'reembolso')
      and body not like 'Reembolso de %' and body not like 'Stock devuelto%';
    update private.audit set detail = private.redact(detail) where target = new.id;
  end if;
  return new;
end;
$$;
create trigger orders_forget before update of email on public.orders
  for each row execute function private.orders_forget();

-- -----------------------------------------------------------------------------
-- Permisos y RLS
-- -----------------------------------------------------------------------------
alter table public.order_events enable row level security;
alter table public.order_refunds enable row level security;
alter table public.order_refund_failures enable row level security;
revoke all on public.order_events, public.order_refunds, public.order_refund_failures from anon, authenticated;

revoke all on function public.admin_orders(text, text), public.admin_order(bigint), public.admin_order_set_status(uuid, text),
  public.admin_orders_mark_shipped(uuid[]), public.admin_order_tracking(uuid, text, text), public.admin_order_note(uuid, text),
  public.admin_order_refund_request(uuid, text), public.admin_order_refund_record(uuid, integer, text, text),
  public.admin_orders_export(uuid[], text, text, text), public.orders_refund_from_stripe(text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_orders(text, text), public.admin_order(bigint), public.admin_order_set_status(uuid, text),
  public.admin_orders_mark_shipped(uuid[]), public.admin_order_tracking(uuid, text, text), public.admin_order_note(uuid, text),
  public.admin_order_refund_request(uuid, text), public.admin_order_refund_record(uuid, integer, text, text),
  public.admin_orders_export(uuid[], text, text, text)
  to authenticated;
grant execute on function public.orders_refund_from_stripe(text, text, text, jsonb) to service_role;

revoke all on function private.order_event(uuid, text, text), private.order_audit_view(uuid), private.order_move_error(text, text, text),
  private.order_matches(public.orders, text), private.order_in_tab(text, text), private.order_row(public.orders),
  private.apply_refund(uuid, integer, text, text), private.refund_not_done(uuid, integer, text, text, text),
  private.order_euros(integer), private.order_set_status(uuid, text), private.orders_forget(),
  private.customer_facts(public.customers), private.customers_from_order()
  from public, anon, authenticated;
