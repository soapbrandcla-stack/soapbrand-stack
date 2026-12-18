-- =============================================================================
-- SOAPBRXND · panel · Taller (pantalla 11): órdenes de trabajo, fichaje de
-- horas y materiales.
--   - work_orders: lo que se cose, se estampa y se empaqueta. Origen: un pedido,
--     un custom (y, si se sabe, la pieza del encargo) o una reposición de una
--     pieza del Market. Fases: cola → corte → confeccion → estampado → listo → hecho.
--   - work_time_entries: el fichaje (empezar/terminar o minutos a mano). Las
--     horas fichadas en órdenes de un custom se suman a las horas reales de su
--     pieza (custom_items.hours_real = lo que ya tenía apuntado el CRM al entrar
--     en el Taller + lo fichado) y cuentan en la rentabilidad real del CRM.
--   - materials + material_movements: stock con mínimo, «Pedir» cuando queda
--     menos del mínimo y cada ajuste con su motivo.
-- Roles (spec general): el Taller es del dueño y del taller. La tienda no lo ve.
-- Al pagar un pedido NO se crea ninguna orden sola: la abre el taller con
-- «+ Orden de trabajo» (o desde la ficha del pedido, «Pasar a taller»).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity unique,
  origin text not null check (origin in ('pedido', 'custom', 'reposicion')),
  order_id uuid references public.orders (id),
  custom_id uuid references public.customs (id),
  custom_item_id uuid references public.custom_items (id) on delete set null,
  product_id uuid references public.products (id),
  variant_id uuid references public.variants (id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  quantity integer not null default 1 check (quantity between 1 and 999),
  phase text not null default 'cola' check (phase in ('cola', 'corte', 'confeccion', 'estampado', 'listo', 'hecho')),
  due_date date,
  planned_minutes integer not null default 0 check (planned_minutes between 0 and 60000),
  assigned_to uuid references public.staff (user_id) on delete set null,
  notes text not null default '' check (char_length(notes) <= 4000),
  phase_changed_at timestamptz not null default now(),
  done_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Cada origen con lo suyo y nada más.
  constraint work_orders_origin_fields check (
    (origin = 'pedido' and order_id is not null and custom_id is null and custom_item_id is null and product_id is null and variant_id is null)
    or (origin = 'custom' and custom_id is not null and order_id is null and product_id is null and variant_id is null)
    or (origin = 'reposicion' and product_id is not null and order_id is null and custom_id is null and custom_item_id is null))
);
create index work_orders_phase_idx on public.work_orders (phase, due_date);
create index work_orders_due_idx on public.work_orders (due_date);
create index work_orders_order_idx on public.work_orders (order_id);
create index work_orders_custom_idx on public.work_orders (custom_id);
create index work_orders_item_idx on public.work_orders (custom_item_id);

-- Fichaje. Abierto = sin fin ni minutos; cerrado = con los dos. Un fichaje a
-- mano entra ya cerrado. Como mucho 16 h por fichaje.
create table public.work_time_entries (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders (id) on delete cascade,
  staff_id uuid references public.staff (user_id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  minutes integer check (minutes between 1 and 960),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint work_time_closed_check check ((ended_at is null) = (minutes is null)),
  constraint work_time_order_check check (ended_at is null or ended_at >= started_at)
);
-- Nadie tiene dos fichajes abiertos a la vez (tampoco con dos pestañas a la vez).
create unique index work_time_one_open_idx on public.work_time_entries (staff_id) where ended_at is null;
create index work_time_order_idx on public.work_time_entries (work_order_id, started_at desc);
create index work_time_day_idx on public.work_time_entries (started_at);

-- Historial de la orden (textos del sistema, sin texto libre: nada que borrar al suprimir datos).
create table public.work_order_events (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders (id) on delete cascade,
  kind text not null check (kind in ('alta', 'fase', 'edicion')),
  body text not null check (char_length(body) between 1 and 300),
  author uuid,
  created_at timestamptz not null default now()
);
create index work_order_events_idx on public.work_order_events (work_order_id, created_at desc);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  unit text not null check (unit in ('m', 'l', 'kg', 'g', 'ud')),
  stock numeric(12, 2) not null default 0 check (stock between 0 and 9999999),
  min_stock numeric(12, 2) not null default 0 check (min_stock between 0 and 9999999),
  -- Texto libre; sin dato, el panel enseña «[Proveedor]».
  supplier text check (char_length(supplier) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.material_movements (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials (id) on delete cascade,
  delta numeric(12, 2) not null,
  stock_after numeric(12, 2) not null,
  reason text not null check (char_length(reason) between 3 and 200),
  author uuid,
  at timestamptz not null default now()
);
create index material_movements_idx on public.material_movements (material_id, at desc);

-- Horas reales que la pieza ya tenía apuntadas en el CRM cuando el Taller abrió
-- su primera orden. Se fijan una sola vez (nulo = la pieza aún no está en el
-- Taller) y desde entonces hours_real = base + lo fichado: nada se pierde.
alter table public.custom_items add column hours_real_base numeric(6, 2) check (hours_real_base >= 0);

-- -----------------------------------------------------------------------------
-- Reglas (las mismas que src/modules/workshop/domain.ts)
-- -----------------------------------------------------------------------------
-- Capacidad semanal: settings.workshop_week_minutes si Ajustes la pone; si no,
-- 40 h (WEEK_CAPACITY_MINUTES en TS). Un valor que no sea un número entero de
-- minutos («40h», 2400.5…) no tumba el Taller: cuenta como 40 h.
create or replace function private.workshop_capacity()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select case when value #>> '{}' ~ '^\d{1,6}$' then (value #>> '{}')::integer end
                   from public.settings where key = 'workshop_week_minutes'), 2400)
$$;

create or replace function private.work_phases()
returns text[] language sql immutable set search_path = '' as $$
  select array['cola', 'corte', 'confeccion', 'estampado', 'listo', 'hecho']
$$;

create or replace function private.work_phase_label(p_phase text)
returns text language sql immutable set search_path = '' as $$
  select case p_phase when 'cola' then 'En cola' when 'corte' then 'Corte y patronaje' when 'confeccion' then 'Confección'
    when 'estampado' then 'Estampado' when 'listo' then 'Listo para enviar' when 'hecho' then 'Hecho' else p_phase end
$$;

-- Paso de fase: adelante o atrás libre entre cola y listo; a «hecho» solo
-- desde «listo»; «hecho» es final. Mismas reglas que canMoveWork().
create or replace function private.work_move_error(p_from text, p_to text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_to is null or not (p_to = any (private.work_phases())) then 'invalid_phase'
    when p_from = p_to then null
    when p_from = 'hecho' then 'work_done'
    when p_to = 'hecho' and p_from <> 'listo' then 'ready_first'
    else null end
$$;

-- «Pedir» cuando queda menos del mínimo (materialStatus en TS).
create or replace function private.material_status(p_stock numeric, p_min numeric)
returns text language sql immutable set search_path = '' as $$
  select case when p_stock < p_min then 'pedir' else 'bien' end
$$;

-- ¿Lleva esta pieza de un custom el Taller? Entonces sus horas reales y su
-- estado salen de las órdenes de trabajo, no del formulario del CRM.
create or replace function private.item_in_workshop(p_item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.work_orders w where w.custom_item_id = p_item)
$$;

-- Horas reales de la pieza = las que ya tenía apuntadas el CRM al entrar en el
-- Taller (hours_real_base, se fija la primera vez) + los minutos fichados en sus
-- órdenes; estado = la fase de su orden menos avanzada («listo» o «hecho» →
-- terminada). Devuelve el antes y el después de las horas y del estado de la
-- pieza para el registro ({} si la pieza no la lleva el Taller).
create or replace function private.work_item_sync(p_item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before public.custom_items;
  v_after public.custom_items;
  v_least text;
begin
  if p_item is null or not private.item_in_workshop(p_item) then
    return '{}'::jsonb;
  end if;
  -- La pieza bloqueada: dos fichajes a la vez en dos órdenes suyas no se pisan la suma.
  select * into v_before from public.custom_items where id = p_item for update;
  if not found then
    return '{}'::jsonb;
  end if;
  select w.phase into v_least from public.work_orders w where w.custom_item_id = p_item
  order by array_position(private.work_phases(), w.phase) limit 1;
  update public.custom_items set
    hours_real_base = coalesce(hours_real_base, hours_real),
    hours_real = coalesce(hours_real_base, hours_real)
                 + round(coalesce((select sum(e.minutes) from public.work_time_entries e
                                   join public.work_orders w on w.id = e.work_order_id
                                   where w.custom_item_id = p_item), 0) / 60.0, 2),
    status = case when v_least in ('listo', 'hecho') then 'terminada' else v_least end
  where id = p_item
  returning * into v_after;
  return jsonb_build_object(
    'horas_pieza', jsonb_build_object('antes', v_before.hours_real, 'despues', v_after.hours_real),
    'estado_pieza', jsonb_build_object('antes', v_before.status, 'despues', v_after.status));
end;
$$;

-- Título por defecto de una orden de un pedido: los nombres de producto de sus
-- líneas (sin datos del cliente) o, sin líneas, «Pedido #N».
create or replace function private.work_order_default_title(p_order uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select left(string_agg(l.product_name || case when l.variant_label <> '' then ' · ' || l.variant_label else '' end, ', ' order by l.product_name), 160)
     from public.order_lines l where l.order_id = p_order),
    (select 'Pedido #' || o.number from public.orders o where o.id = p_order))
$$;

-- Ninguna escritura con texto libre en una orden de un cliente borrado (como
-- assert_customer_live en el CRM): ni la del custom de una ficha borrada ni la
-- de un pedido que ya lleva el email fantasma de la supresión.
create or replace function private.work_order_assert_live(p_custom uuid, p_order uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_custom is not null then
    perform private.assert_customer_live((select c.customer_id from public.customs c where c.id = p_custom));
  end if;
  if p_order is not null and exists (select 1 from public.orders o where o.id = p_order and o.email like '%@anonimo.invalid') then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;
end;
$$;

create or replace function private.work_event(p_order uuid, p_kind text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.work_order_events (work_order_id, kind, body, author) values (p_order, p_kind, left(p_body, 300), auth.uid())
$$;

create or replace function private.work_order_row(p_w public.work_orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_w.id, 'number', p_w.number, 'origin', p_w.origin, 'title', p_w.title, 'quantity', p_w.quantity, 'phase', p_w.phase,
    'due_date', p_w.due_date, 'planned_minutes', p_w.planned_minutes,
    'logged_minutes', (select coalesce(sum(e.minutes), 0) from public.work_time_entries e where e.work_order_id = p_w.id),
    'assigned_to', p_w.assigned_to,
    'assigned_name', (select s.name from public.staff s where s.user_id = p_w.assigned_to),
    'order', (select jsonb_build_object('id', o.id, 'number', o.number) from public.orders o where o.id = p_w.order_id),
    'custom', (select jsonb_build_object('id', c.id, 'number', c.number, 'item_id', p_w.custom_item_id,
                                         'item_name', (select i.name from public.custom_items i where i.id = p_w.custom_item_id))
               from public.customs c where c.id = p_w.custom_id),
    'product', (select jsonb_build_object('id', p.id, 'slug', p.slug, 'name', p.name, 'drop_number', d.number,
                                          'variant_label', (select nullif(private.variant_label(v.options, s.options), '')
                                                            from public.variants v join public.supports s on s.id = p.support_id
                                                            where v.id = p_w.variant_id))
                from public.products p join public.drops d on d.id = p.drop_id where p.id = p_w.product_id),
    'open_timer', exists (select 1 from public.work_time_entries e where e.work_order_id = p_w.id and e.ended_at is null),
    'phase_changed_at', p_w.phase_changed_at, 'created_at', p_w.created_at, 'updated_at', p_w.updated_at)
$$;

create or replace function private.work_order_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', w.title, 'quantity', w.quantity, 'due_date', w.due_date, 'planned_minutes', w.planned_minutes,
    'assigned_to', w.assigned_to, 'notes', w.notes)
  from public.work_orders w where w.id = p_id
$$;

-- Fichaje abierto de quien llama (o null).
create or replace function private.my_timer()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('entry_id', e.id, 'work_order_id', w.id, 'number', w.number, 'title', w.title, 'started_at', e.started_at)
  from public.work_time_entries e join public.work_orders w on w.id = e.work_order_id
  where e.staff_id = auth.uid() and e.ended_at is null
$$;

create or replace function private.material_row(p_m public.materials)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_m.id, 'name', p_m.name, 'unit', p_m.unit, 'stock', p_m.stock, 'min_stock', p_m.min_stock,
    'supplier', p_m.supplier, 'active', p_m.active, 'updated_at', p_m.updated_at,
    'status', private.material_status(p_m.stock, p_m.min_stock))
$$;

-- -----------------------------------------------------------------------------
-- Lecturas del panel (dueño y taller)
-- -----------------------------------------------------------------------------
-- La semana (lunes a sábado, días de Madrid) que contiene p_week (por defecto,
-- hoy): por día, horas previstas de lo que vence ese día sin estar hecho y minutos fichados;
-- órdenes sin terminar (el tablero las agrupa por fase en TS); material por
-- pedir y el fichaje abierto de quien mira.
create or replace function public.admin_workshop(p_week date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_start date;
begin
  perform private.require_role(array['dueno', 'taller']);
  v_start := coalesce(p_week, v_today);
  v_start := v_start - (extract(isodow from v_start)::integer - 1);
  return jsonb_build_object(
    'today', v_today, 'week_start', v_start, 'capacity_minutes', private.workshop_capacity(),
    'days', (select jsonb_agg(jsonb_build_object(
               'date', v_start + g,
               'planned_minutes', (select coalesce(sum(w.planned_minutes), 0) from public.work_orders w
                                   where w.due_date = v_start + g and w.phase <> 'hecho'),
               'logged_minutes', (select coalesce(sum(e.minutes), 0) from public.work_time_entries e
                                  where e.minutes is not null and (e.started_at at time zone 'Europe/Madrid')::date = v_start + g))
             order by g) from generate_series(0, 5) g),
    'orders', coalesce((select jsonb_agg(private.work_order_row(w) order by w.due_date nulls last, w.number)
                        from public.work_orders w where w.phase <> 'hecho'), '[]'::jsonb),
    'materials_to_order', (select count(*) from public.materials m where m.active and private.material_status(m.stock, m.min_stock) = 'pedir'),
    'my_timer', private.my_timer());
end;
$$;

create or replace function public.admin_work_order(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_w public.work_orders;
begin
  perform private.require_role(array['dueno', 'taller']);
  select * into v_w from public.work_orders where id = p_id;
  if not found then
    return null;
  end if;
  return private.work_order_row(v_w) || jsonb_build_object(
    'notes', v_w.notes,
    'my_timer', private.my_timer(),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'started_at', e.started_at, 'ended_at', e.ended_at,
                                                             'minutes', e.minutes, 'note', e.note, 'mine', e.staff_id = auth.uid(),
                                                             'staff_name', (select s.name from public.staff s where s.user_id = e.staff_id))
                                          order by e.started_at desc, e.id)
                         from public.work_time_entries e where e.work_order_id = v_w.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'body', x.body, 'created_at', x.created_at,
                                                            'author', (select s.name from public.staff s where s.user_id = x.author))
                                         order by x.created_at desc, x.id)
                        from public.work_order_events x where x.work_order_id = v_w.id), '[]'::jsonb));
end;
$$;

-- Lo que se puede elegir al abrir una orden. Solo lo justo: de los customs, el
-- código y los nombres de sus piezas (el taller no ve el CRM).
create or replace function public.admin_workshop_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'taller']);
  return jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number,
                          'label', (select coalesce(string_agg(l.product_name || case when l.variant_label <> '' then ' · ' || l.variant_label else '' end
                                                               || case when l.quantity > 1 then ' × ' || l.quantity else '' end, ', ' order by l.product_name), '')
                                    from public.order_lines l where l.order_id = o.id)) order by o.number desc)
                        from public.orders o where o.status in ('paid', 'preparing', 'needs_attention')
                          and o.email not like '%@anonimo.invalid'), '[]'::jsonb),
    'customs', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'due_date', coalesce(c.due_date, c.event_date),
                           'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.position)
                                              from public.custom_items i where i.custom_id = c.id), '[]'::jsonb)) order by c.number)
                         from public.customs c join public.customers k on k.id = c.customer_id
                         where c.stage in ('senal', 'produccion') and k.anonymized_at is null), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                            'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'label', private.variant_label(v.options, s.options)) order by v.sku)
                                                  from public.variants v where v.product_id = p.id and v.active), '[]'::jsonb)) order by p.name)
                          from public.products p join public.supports s on s.id = p.support_id where p.active), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', s.user_id, 'name', s.name) order by s.name)
                       from public.staff s where s.active and s.role in ('dueno', 'taller')), '[]'::jsonb));
end;
$$;

-- Materiales activos (o el pedido aunque esté retirado) y los últimos 50 movimientos del pedido.
create or replace function public.admin_materials(p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'taller']);
  return jsonb_build_object(
    'materials', coalesce((select jsonb_agg(private.material_row(m) order by m.name, m.id) from public.materials m
                           where m.active or m.id = p_id), '[]'::jsonb),
    'movements', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'delta', x.delta, 'stock_after', x.stock_after, 'reason', x.reason,
                                                               'at', x.at, 'author', (select s.name from public.staff s where s.user_id = x.author))
                                            order by x.at desc, x.id)
                           from (select * from public.material_movements mm where mm.material_id = p_id order by mm.at desc limit 50) x), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras del panel (dueño y taller), todas en private.audit
-- -----------------------------------------------------------------------------
-- Alta (p_id nulo, con el origen) o edición (título, cantidad, fecha, horas
-- previstas, a quién va y notas; el origen no cambia). Una orden hecha no se toca.
create or replace function public.admin_work_order_save(p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_w public.work_orders;
  v_title text;
  v_qty integer;
  v_minutes integer;
  v_due date;
  v_assigned uuid;
  v_notes text;
  v_origin text;
  v_order public.orders;
  v_custom public.customs;
  v_item uuid;
  v_product public.products;
  v_variant uuid;
  v_default text;
  v_before jsonb;
  v_diff jsonb;
  v_sync jsonb;
begin
  perform private.require_role(array['dueno', 'taller']);
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'invalid_work_order' using errcode = '22023';
  end if;
  begin
    v_qty := (p_data ->> 'quantity')::integer;
    v_minutes := coalesce((p_data ->> 'planned_minutes')::integer, 0);
    v_due := nullif(p_data ->> 'due_date', '')::date;
    v_assigned := nullif(p_data ->> 'assigned_to', '')::uuid;
  exception when others then
    raise exception 'invalid_work_order' using errcode = '22023';
  end;
  v_title := left(btrim(regexp_replace(coalesce(p_data ->> 'title', ''), '\s+', ' ', 'g')), 160);
  v_notes := btrim(coalesce(p_data ->> 'notes', ''));
  if v_qty is null or v_qty not between 1 and 999 or v_minutes not between 0 and 60000 or char_length(v_notes) > 4000 then
    raise exception 'invalid_work_order' using errcode = '22023';
  end if;
  if v_assigned is not null and not exists (select 1 from public.staff s where s.user_id = v_assigned and s.active and s.role in ('dueno', 'taller')) then
    raise exception 'unknown_staff' using errcode = '22023';
  end if;

  if p_id is null then
    v_origin := p_data ->> 'origin';
    begin
      if v_origin = 'pedido' then
        select * into v_order from public.orders where id = (p_data ->> 'order_id')::uuid and status in ('paid', 'preparing', 'needs_attention');
        if v_order.id is null then
          raise exception 'invalid_origin' using errcode = '22023';
        end if;
        v_default := private.work_order_default_title(v_order.id);
      elsif v_origin = 'custom' then
        select * into v_custom from public.customs where id = (p_data ->> 'custom_id')::uuid and stage not in ('cobrado', 'perdido');
        if v_custom.id is null then
          raise exception 'invalid_origin' using errcode = '22023';
        end if;
        v_item := nullif(p_data ->> 'custom_item_id', '')::uuid;
        if v_item is not null then
          select i.name into v_default from public.custom_items i where i.id = v_item and i.custom_id = v_custom.id;
          if v_default is null then
            raise exception 'invalid_origin' using errcode = '22023';
          end if;
        else
          v_default := 'Custom CU-' || lpad(v_custom.number::text, 3, '0');
        end if;
      elsif v_origin = 'reposicion' then
        select * into v_product from public.products where id = (p_data ->> 'product_id')::uuid;
        if v_product.id is null then
          raise exception 'invalid_origin' using errcode = '22023';
        end if;
        v_variant := nullif(p_data ->> 'variant_id', '')::uuid;
        v_default := v_product.name;
        if v_variant is not null then
          select v_product.name || coalesce(' · ' || nullif(private.variant_label(v.options, s.options), ''), '') into v_default
          from public.variants v join public.supports s on s.id = v_product.support_id
          where v.id = v_variant and v.product_id = v_product.id;
          if not found then
            raise exception 'invalid_origin' using errcode = '22023';
          end if;
        end if;
      else
        raise exception 'invalid_origin' using errcode = '22023';
      end if;
    exception when invalid_text_representation then
      raise exception 'invalid_origin' using errcode = '22023';
    end;
    -- Un encargo de una ficha borrada (o un pedido de un cliente borrado) ya no abre trabajo nuevo.
    perform private.work_order_assert_live(v_custom.id, v_order.id);
    insert into public.work_orders (origin, order_id, custom_id, custom_item_id, product_id, variant_id, title, quantity, due_date,
                                    planned_minutes, assigned_to, notes, created_by)
    values (v_origin, v_order.id, v_custom.id, v_item, v_product.id, v_variant, coalesce(nullif(v_title, ''), left(v_default, 160)),
            v_qty, coalesce(v_due, case when v_custom.id is not null then coalesce(v_custom.due_date, v_custom.event_date) end),
            v_minutes, v_assigned, v_notes, auth.uid())
    returning * into v_w;
    perform private.work_event(v_w.id, 'alta', 'Orden abierta.');
    -- La primera orden de una pieza conserva sus horas del CRM y le pone el estado del Taller: antes y después al registro.
    v_sync := private.work_item_sync(v_item);
    perform private.log('work_order_create', v_w.id, jsonb_build_object('origin', v_origin,
      'origen', coalesce(v_order.id, v_custom.id, v_product.id), 'pieza', coalesce(v_item, v_variant))
      || v_sync || private.diff(null, private.work_order_audit_view(v_w.id)));
    return private.work_order_row(v_w);
  end if;

  select * into v_w from public.work_orders where id = p_id for update;
  if not found then
    raise exception 'unknown_work_order' using errcode = '22023';
  end if;
  if v_w.phase = 'hecho' then
    raise exception 'work_done' using errcode = '22023';
  end if;
  perform private.work_order_assert_live(v_w.custom_id, v_w.order_id);
  if v_title = '' then
    raise exception 'invalid_work_order' using errcode = '22023';
  end if;
  v_before := private.work_order_audit_view(p_id);
  update public.work_orders set title = v_title, quantity = v_qty, due_date = v_due, planned_minutes = v_minutes,
    assigned_to = v_assigned, notes = v_notes, updated_at = now()
  where id = p_id returning * into v_w;
  v_diff := private.diff(v_before, private.work_order_audit_view(p_id));
  if v_diff <> '{}'::jsonb then
    perform private.work_event(p_id, 'edicion', 'Cambia: ' || (
      select string_agg(case k when 'title' then 'título' when 'quantity' then 'cantidad' when 'due_date' then 'fecha'
                               when 'planned_minutes' then 'horas previstas' when 'assigned_to' then 'a quién va' else 'notas' end, ', '
             order by array_position(array['title', 'quantity', 'due_date', 'planned_minutes', 'assigned_to', 'notes'], k))
      from jsonb_object_keys(v_diff) k) || '.');
    perform private.log('work_order_save', p_id, v_diff);
  end if;
  return private.work_order_row(v_w);
end;
$$;

-- Pasar de fase (tablero y ficha, sin arrastre obligatorio).
create or replace function public.admin_work_order_move(p_id uuid, p_phase text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_w public.work_orders;
  v_from text;
  v_err text;
  v_sync jsonb;
begin
  perform private.require_role(array['dueno', 'taller']);
  select * into v_w from public.work_orders where id = p_id for update;
  if not found then
    raise exception 'unknown_work_order' using errcode = '22023';
  end if;
  v_err := private.work_move_error(v_w.phase, p_phase);
  if v_err is not null then
    raise exception '%', v_err using errcode = '22023';
  end if;
  if p_phase = v_w.phase then
    return private.work_order_row(v_w);
  end if;
  if p_phase = 'hecho' and exists (select 1 from public.work_time_entries e where e.work_order_id = p_id and e.ended_at is null) then
    raise exception 'time_open_in_order' using errcode = '22023';
  end if;
  v_from := v_w.phase;
  update public.work_orders set phase = p_phase, phase_changed_at = now(), updated_at = now(),
    done_at = case when p_phase = 'hecho' then now() end
  where id = p_id returning * into v_w;
  perform private.work_event(p_id, 'fase', 'Pasa a «' || private.work_phase_label(p_phase) || '».');
  v_sync := private.work_item_sync(v_w.custom_item_id);
  perform private.log('work_order_move', p_id, jsonb_build_object('phase', jsonb_build_object('antes', v_from, 'despues', p_phase))
    || case when v_sync = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('pieza', v_w.custom_item_id) || v_sync end);
  return private.work_order_row(v_w);
end;
$$;

-- Fichar con la sesión de quien llama: 'start' (empezar), 'stop' (terminar
-- el suyo en esa orden; p_minutes corrige si se olvidó parar) o 'add'
-- (minutos a mano, por defecto terminando ahora). Un fichaje abierto por
-- persona; no se ficha en una orden hecha ni en una de un custom cobrado o
-- perdido; lo de a mano no pisa el abierto; al terminar, no más minutos de los
-- que han pasado; con nota, nunca en una orden de un cliente borrado.
create or replace function public.admin_time_log(p_order uuid, p_action text, p_minutes integer default null,
                                                 p_note text default null, p_started timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_w public.work_orders;
  v_e public.work_time_entries;
  v_min integer;
  v_start timestamptz;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_sync jsonb;
begin
  perform private.require_role(array['dueno', 'taller']);
  if p_action is null or p_action not in ('start', 'stop', 'add') or char_length(v_note) > 500 then
    raise exception 'invalid_time' using errcode = '22023';
  end if;
  select * into v_w from public.work_orders where id = p_order for update;
  if not found then
    raise exception 'unknown_work_order' using errcode = '22023';
  end if;
  if v_note is not null then
    perform private.work_order_assert_live(v_w.custom_id, v_w.order_id);
  end if;

  if p_action = 'stop' then
    select * into v_e from public.work_time_entries e
    where e.work_order_id = p_order and e.staff_id = auth.uid() and e.ended_at is null for update;
    if not found then
      raise exception 'no_open_time' using errcode = '22023';
    end if;
    v_min := coalesce(p_minutes, greatest(1, round(extract(epoch from now() - v_e.started_at) / 60)::integer));
    if v_min < 1 then
      raise exception 'invalid_time' using errcode = '22023';
    elsif v_min > 960 then
      raise exception 'time_too_long' using errcode = '22023';
    elsif v_min > greatest(1, ceil(extract(epoch from now() - v_e.started_at) / 60)) then
      raise exception 'time_beyond_elapsed' using errcode = '22023';
    end if;
    update public.work_time_entries set ended_at = greatest(now(), started_at), minutes = v_min, note = coalesce(v_note, note)
    where id = v_e.id returning * into v_e;
  else
    if v_w.phase = 'hecho' then
      raise exception 'work_done' using errcode = '22023';
    end if;
    -- Un custom cobrado (o perdido) tiene la contabilidad cerrada: no suma horas nuevas.
    if exists (select 1 from public.customs c where c.id = v_w.custom_id and c.stage in ('cobrado', 'perdido')) then
      raise exception 'work_custom_closed' using errcode = '22023';
    end if;
    if p_action = 'start' then
      if exists (select 1 from public.work_time_entries e where e.staff_id = auth.uid() and e.ended_at is null) then
        raise exception 'time_open' using errcode = '22023';
      end if;
      begin
        insert into public.work_time_entries (work_order_id, staff_id, started_at) values (p_order, auth.uid(), now()) returning * into v_e;
      exception when unique_violation then
        raise exception 'time_open' using errcode = '22023';
      end;
    else
      if p_minutes is null or p_minutes not between 1 and 960 then
        raise exception 'invalid_time' using errcode = '22023';
      end if;
      v_start := coalesce(p_started, now() - make_interval(mins => p_minutes));
      if v_start > now() or v_start < now() - interval '62 days' then
        raise exception 'invalid_time' using errcode = '22023';
      end if;
      if exists (select 1 from public.work_time_entries e where e.staff_id = auth.uid() and e.ended_at is null
                 and e.started_at < v_start + make_interval(mins => p_minutes)) then
        raise exception 'time_overlap' using errcode = '22023';
      end if;
      insert into public.work_time_entries (work_order_id, staff_id, started_at, ended_at, minutes, note)
      values (p_order, auth.uid(), v_start, v_start + make_interval(mins => p_minutes), p_minutes, v_note)
      returning * into v_e;
    end if;
  end if;

  update public.work_orders set updated_at = now() where id = p_order;
  v_sync := private.work_item_sync(v_w.custom_item_id);
  perform private.log('time_' || p_action, p_order, jsonb_build_object('entrada', v_e.id, 'minutos', v_e.minutes,
    'nota', v_e.note is not null) || v_sync);
  return jsonb_build_object('entry_id', v_e.id, 'minutes', v_e.minutes, 'started_at', v_e.started_at, 'ended_at', v_e.ended_at);
end;
$$;

-- Alta (p_id nulo, con el stock de partida) o edición (nombre, unidad,
-- mínimo, proveedor y si sigue en la lista). El stock solo cambia con un ajuste.
create or replace function public.admin_material_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_m public.materials;
  v_name text := left(btrim(coalesce(p_data ->> 'name', '')), 121);
  v_unit text := p_data ->> 'unit';
  v_min numeric;
  v_stock numeric;
  v_supplier text := nullif(btrim(coalesce(p_data ->> 'supplier', '')), '');
  v_active boolean;
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'taller']);
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'invalid_material' using errcode = '22023';
  end if;
  begin
    v_min := round(coalesce((p_data ->> 'min_stock')::numeric, 0), 2);
    v_stock := round(coalesce((p_data ->> 'stock')::numeric, 0), 2);
    v_active := coalesce((p_data ->> 'active')::boolean, true);
  exception when others then
    raise exception 'invalid_material' using errcode = '22023';
  end;
  if char_length(v_name) not between 1 and 120 or v_unit is null or v_unit not in ('m', 'l', 'kg', 'g', 'ud')
     or v_min not between 0 and 9999999 or v_stock not between 0 and 9999999 or char_length(v_supplier) > 120 then
    raise exception 'invalid_material' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.materials (name, unit, stock, min_stock, supplier) values (v_name, v_unit, v_stock, v_min, v_supplier) returning * into v_m;
    if v_stock > 0 then
      insert into public.material_movements (material_id, delta, stock_after, reason, author) values (v_m.id, v_stock, v_stock, 'Alta con stock de partida', auth.uid());
    end if;
    perform private.log('material_create', v_m.id, jsonb_build_object('name', v_name, 'unit', v_unit, 'stock', v_stock, 'min_stock', v_min));
    return v_m.id;
  end if;
  select * into v_m from public.materials where id = p_id for update;
  if not found then
    raise exception 'unknown_material' using errcode = '22023';
  end if;
  v_before := jsonb_build_object('name', v_m.name, 'unit', v_m.unit, 'min_stock', v_m.min_stock, 'supplier', v_m.supplier, 'active', v_m.active);
  update public.materials set name = v_name, unit = v_unit, min_stock = v_min, supplier = v_supplier, active = v_active, updated_at = now()
  where id = p_id returning * into v_m;
  perform private.log('material_save', p_id, private.diff(v_before,
    jsonb_build_object('name', v_m.name, 'unit', v_m.unit, 'min_stock', v_m.min_stock, 'supplier', v_m.supplier, 'active', v_m.active)));
  return p_id;
end;
$$;

-- Ajuste de stock de un material: suma, resta o deja en un valor, con motivo.
-- Nunca por debajo de 0. Queda en material_movements y en el registro.
create or replace function public.admin_material_adjust(p_id uuid, p_mode text, p_value numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_m public.materials;
  v_new numeric;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_role(array['dueno', 'taller']);
  if p_mode is null or p_mode not in ('add', 'remove', 'set') or p_value is null or p_value < 0
     or (p_mode <> 'set' and p_value = 0) then
    raise exception 'invalid_adjust' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 3 and 200 then
    raise exception 'adjust_reason' using errcode = '22023';
  end if;
  select * into v_m from public.materials where id = p_id for update;
  if not found then
    raise exception 'unknown_material' using errcode = '22023';
  end if;
  v_new := round(case p_mode when 'add' then v_m.stock + p_value when 'remove' then v_m.stock - p_value else p_value end, 2);
  if v_new < 0 or v_new > 9999999 then
    raise exception 'invalid_adjust' using errcode = '22023';
  end if;
  if v_new <> v_m.stock then
    insert into public.material_movements (material_id, delta, stock_after, reason, author) values (p_id, v_new - v_m.stock, v_new, v_reason, auth.uid());
    perform private.log('material_adjust', p_id, jsonb_build_object('stock', jsonb_build_object('antes', v_m.stock, 'despues', v_new), 'motivo', v_reason));
  end if;
  update public.materials set stock = v_new, updated_at = now() where id = p_id returning * into v_m;
  return private.material_row(v_m);
end;
$$;

-- -----------------------------------------------------------------------------
-- CRM: la rentabilidad real usa las horas fichadas
-- -----------------------------------------------------------------------------
-- Redefinidas desde 20261216090000_panel_crm.sql con el mínimo cambio:
--   admin_crm_custom: cada pieza dice si la lleva el Taller («workshop»), y el
--     encargo trae las horas fichadas en órdenes sin pieza y sus órdenes.
--   admin_crm_custom_save: el estado y las horas reales de una pieza con
--     órdenes de trabajo no se pisan desde el formulario del CRM.
-- La rentabilidad (profitability() en src/modules/crm/domain.ts) suma las
-- horas reales de las piezas y las de órdenes sin pieza.
create or replace function public.admin_crm_custom(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_c public.customs;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customs where id = p_id;
  if not found then
    return null;
  end if;
  return private.custom_summary(v_c) || jsonb_build_object(
    'brief', v_c.brief,
    'workshop_rate_cents', private.workshop_rate(),
    'quote_lines', coalesce((select jsonb_agg(jsonb_build_object('concept', q.concept, 'cents', q.cents) order by q.position)
                             from public.custom_quote_lines q where q.custom_id = v_c.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'status', i.status,
                                          'hours_planned', i.hours_planned, 'hours_real', i.hours_real,
                                          'material_cents', i.material_cents, 'workshop', private.item_in_workshop(i.id)) order by i.position)
                       from public.custom_items i where i.custom_id = v_c.id), '[]'::jsonb),
    -- Taller (20261217090000): horas fichadas en órdenes del encargo sin pieza, y sus órdenes.
    'workshop_hours_unassigned', (select round(coalesce(sum(e.minutes), 0) / 60.0, 2) from public.work_time_entries e
                                  join public.work_orders w on w.id = e.work_order_id
                                  where w.custom_id = v_c.id and w.custom_item_id is null),
    'work_orders', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'number', w.number, 'title', w.title, 'quantity', w.quantity,
                                                                 'phase', w.phase, 'item_id', w.custom_item_id) order by w.number)
                             from public.work_orders w where w.custom_id = v_c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'body', e.body, 'created_at', e.created_at,
                                           'author', (select s.name from public.staff s where s.user_id = e.author))
                                         order by e.created_at desc)
                        from public.custom_events e where e.custom_id = v_c.id), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_crm_custom_save(p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customs;
  v_before jsonb;
  v_total bigint;
  v_item jsonb;
  v_n bigint;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customs where id = p_id for update;
  if not found then
    raise exception 'unknown_custom' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'invalid_custom' using errcode = '22023';
  end if;
  -- Cobrado es final: ni importes ni piezas (la contabilidad ya está cerrada).
  if v_c.stage = 'cobrado' then
    raise exception 'custom_closed' using errcode = '22023';
  end if;
  perform private.assert_customer_live(v_c.customer_id);
  v_before := private.custom_audit_view(p_id);

  if p_data ? 'quote_lines' then
    if v_c.stage = 'entregado' then
      raise exception 'quote_locked' using errcode = '22023';
    end if;
    if jsonb_typeof(p_data -> 'quote_lines') <> 'array' or jsonb_array_length(p_data -> 'quote_lines') > 30
       or exists (select 1 from jsonb_array_elements(p_data -> 'quote_lines') l
                  where char_length(btrim(coalesce(l ->> 'concept', ''))) > 160) then
      raise exception 'invalid_quote' using errcode = '22023';
    end if;
    select sum((l ->> 'cents')::integer) into v_total
    from jsonb_array_elements(p_data -> 'quote_lines') l where btrim(coalesce(l ->> 'concept', '')) <> '';
    if v_total < 0 then
      raise exception 'invalid_quote' using errcode = '22023';
    end if;
    -- Con la señal pedida, el presupuesto ya no se puede quedar en nada.
    if v_c.stage in ('senal', 'produccion') and coalesce(v_total, 0) <= 0 then
      raise exception 'quote_required' using errcode = '22023';
    end if;
    delete from public.custom_quote_lines where custom_id = p_id;
    insert into public.custom_quote_lines (custom_id, concept, cents, position)
    select p_id, btrim(l ->> 'concept'), (l ->> 'cents')::integer, n
    from jsonb_array_elements(p_data -> 'quote_lines') with ordinality as x(l, n)
    where btrim(coalesce(l ->> 'concept', '')) <> '';
  end if;

  -- Piezas: las que llegan con id se actualizan (el id no cambia: el taller
  -- podrá colgar órdenes de ellas), las nuevas se crean y las que faltan se borran.
  if p_data ? 'items' then
    if jsonb_typeof(p_data -> 'items') <> 'array' or jsonb_array_length(p_data -> 'items') > 30 then
      raise exception 'invalid_items' using errcode = '22023';
    end if;
    delete from public.custom_items where custom_id = p_id and id not in (
      select (i ->> 'id')::uuid from jsonb_array_elements(p_data -> 'items') i
      where nullif(i ->> 'id', '') is not null and btrim(coalesce(i ->> 'name', '')) <> '');
    for v_item, v_n in
      select i, n from jsonb_array_elements(p_data -> 'items') with ordinality as x(i, n)
      where btrim(coalesce(i ->> 'name', '')) <> ''
    loop
      -- Taller (20261217090000): si la pieza tiene órdenes de trabajo, su estado y sus horas reales los pone el Taller.
      update public.custom_items set
        name = btrim(v_item ->> 'name'),
        status = case when private.item_in_workshop(id) then status else coalesce(v_item ->> 'status', 'cola') end,
        hours_planned = coalesce((v_item ->> 'hours_planned')::numeric, 0),
        hours_real = case when private.item_in_workshop(id) then hours_real else coalesce((v_item ->> 'hours_real')::numeric, 0) end,
        material_cents = coalesce((v_item ->> 'material_cents')::integer, 0), position = v_n
      where id = nullif(v_item ->> 'id', '')::uuid and custom_id = p_id;
      if not found then
        insert into public.custom_items (custom_id, name, status, hours_planned, hours_real, material_cents, position)
        values (p_id, btrim(v_item ->> 'name'), coalesce(v_item ->> 'status', 'cola'),
                coalesce((v_item ->> 'hours_planned')::numeric, 0), coalesce((v_item ->> 'hours_real')::numeric, 0),
                coalesce((v_item ->> 'material_cents')::integer, 0), v_n);
      end if;
    end loop;
  end if;

  update public.customs set
    title = coalesce(nullif(btrim(p_data ->> 'title'), ''), title),
    brief = case when p_data ? 'brief' then left(coalesce(p_data ->> 'brief', ''), 8000) else brief end,
    event_label = case when p_data ? 'event_label' then left(nullif(btrim(p_data ->> 'event_label'), ''), 120) else event_label end,
    event_date = case when p_data ? 'event_date' then nullif(p_data ->> 'event_date', '')::date else event_date end,
    due_date = case when p_data ? 'due_date' then nullif(p_data ->> 'due_date', '')::date else due_date end,
    confidential_until = case when p_data ? 'confidential_until' then nullif(p_data ->> 'confidential_until', '')::date else confidential_until end,
    deposit_cents = case when p_data ? 'deposit_cents' then nullif(p_data ->> 'deposit_cents', '')::integer else deposit_cents end,
    quote_cents = case when p_data ? 'quote_lines'
                       then (select nullif(sum(q.cents), 0) from public.custom_quote_lines q where q.custom_id = p_id)
                       else quote_cents end,
    updated_at = now()
  where id = p_id
  returning * into v_c;
  perform private.log('custom_save', p_id, private.diff(v_before, private.custom_audit_view(p_id)));
  return private.custom_summary(v_c);
end;
$$;

-- -----------------------------------------------------------------------------
-- Derecho de supresión: al borrar los datos de un cliente (admin_crm_customer_forget
-- marca anonymized_at al final), todas sus órdenes de trabajo (las de sus
-- customs y las de sus pedidos) pierden las notas y el título libre (vuelve a
-- «OT-NNN» o, en las de pedido, a los nombres de producto), los fichajes pierden
-- las notas y el registro de esas órdenes se queda sin valores. Desde entonces
-- no se escribe texto libre en ellas (work_order_assert_live).
-- -----------------------------------------------------------------------------
create or replace function private.work_orders_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    v_ids := array(select w.id from public.work_orders w
                   where w.custom_id in (select c.id from public.customs c where c.customer_id = new.id)
                      or w.order_id in (select o.id from public.orders o where lower(btrim(o.email)) in (old.email, new.email)));
    update public.work_orders set notes = '',
      title = case when origin = 'pedido' then coalesce(private.work_order_default_title(order_id), 'OT-' || lpad(number::text, 3, '0'))
                   else 'OT-' || lpad(number::text, 3, '0') end,
      updated_at = now()
    where id = any (v_ids);
    update public.work_time_entries set note = null where work_order_id = any (v_ids);
    update private.audit set detail = private.redact(detail) where target = any (v_ids);
  end if;
  return null;
end;
$$;
create trigger customers_forget_workshop after update of anonymized_at on public.customers
  for each row execute function private.work_orders_forget();

-- -----------------------------------------------------------------------------
-- Permisos y RLS: nada se lee ni se escribe directamente; solo por funciones.
-- -----------------------------------------------------------------------------
alter table public.work_orders enable row level security;
alter table public.work_time_entries enable row level security;
alter table public.work_order_events enable row level security;
alter table public.materials enable row level security;
alter table public.material_movements enable row level security;
revoke all on public.work_orders, public.work_time_entries, public.work_order_events, public.materials, public.material_movements
  from anon, authenticated;

revoke all on function public.admin_workshop(date), public.admin_work_order(uuid), public.admin_workshop_options(),
  public.admin_materials(uuid), public.admin_work_order_save(uuid, jsonb), public.admin_work_order_move(uuid, text),
  public.admin_time_log(uuid, text, integer, text, timestamptz), public.admin_material_save(uuid, jsonb),
  public.admin_material_adjust(uuid, text, numeric, text)
  from public, anon;
-- Las admin_* las llama el usuario con su sesión: cada una comprueba rol (dueño o taller) y aal2.
grant execute on function public.admin_workshop(date), public.admin_work_order(uuid), public.admin_workshop_options(),
  public.admin_materials(uuid), public.admin_work_order_save(uuid, jsonb), public.admin_work_order_move(uuid, text),
  public.admin_time_log(uuid, text, integer, text, timestamptz), public.admin_material_save(uuid, jsonb),
  public.admin_material_adjust(uuid, text, numeric, text)
  to authenticated;

revoke all on function private.workshop_capacity(), private.work_phases(), private.work_phase_label(text), private.work_move_error(text, text),
  private.material_status(numeric, numeric), private.item_in_workshop(uuid), private.work_item_sync(uuid), private.work_event(uuid, text, text),
  private.work_order_default_title(uuid), private.work_order_assert_live(uuid, uuid),
  private.work_order_row(public.work_orders), private.work_order_audit_view(uuid), private.my_timer(), private.material_row(public.materials),
  private.work_orders_forget()
  from public, anon, authenticated;
