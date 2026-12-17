-- =============================================================================
-- SOAPBRXND · panel · Market y stock (04) y Pieza (05)
-- Estado de pieza (borrador, publicada, despublicada), tirada y unidades de la
-- edición, coste por unidad, movimientos de stock auditados, fotos reales en
-- Storage (bucket público «productos») y funciones admin_* del Market.
-- Lee y escribe: dueño y tienda. El taller no ve el Market.
-- La tienda pública solo ve lo publicado (vista, políticas y checkout).
-- Diseño: canvas «SOAPBRXND · Back-office y CRM», pantallas 04 y 05.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Piezas: estado, tirada y textos con límite
-- -----------------------------------------------------------------------------
-- Lo que ya existe está a la venta: nace «publicada». Lo nuevo del panel, en borrador.
alter table public.products
  add column status text not null default 'published' check (status in ('draft', 'published', 'hidden')),
  add column edition text check (edition in ('unica', 'limitada', 'numerada')),
  add column edition_size integer check (edition_size between 1 and 9999),
  add column show_left boolean not null default true,
  add column updated_at timestamptz not null default now();
alter table public.products alter column status set default 'draft';
-- Pieza única = 1 unidad; limitada y numerada dicen cuántas.
alter table public.products add constraint products_edition_units_check
  check ((edition is null and edition_size is null) or (edition = 'unica' and edition_size = 1) or (edition in ('limitada', 'numerada') and edition_size is not null));
-- Límites de los textos (not valid: no se revisan filas antiguas, sí todo lo que se escriba).
alter table public.products add constraint products_text_check
  check (char_length(name) between 1 and 120 and char_length(description) <= 2000 and char_length(care) <= 500) not valid;

-- Orden de las tallas en la ficha (las antiguas, 0: se ordenan por id).
alter table public.variants add column position integer not null default 0;

-- Coste por unidad (materiales y packaging en céntimos; horas de taller previstas en minutos).
create table public.product_costs (
  product_id uuid primary key references public.products (id) on delete cascade,
  materials_cents integer not null check (materials_cents between 0 and 10000000),
  minutes integer not null check (minutes between 0 and 100000),
  packaging_cents integer not null check (packaging_cents between 0 and 1000000),
  updated_at timestamptz not null default now()
);

-- Cada cambio de stock hecho desde el panel, con su motivo (las ventas y
-- reembolsos ya quedan en pedidos e historial).
create table public.stock_movements (
  id bigint generated always as identity primary key,
  variant_id uuid not null references public.variants (id) on delete cascade,
  delta integer not null,
  stock_after integer not null check (stock_after >= 0),
  reason text not null check (char_length(reason) between 1 and 200),
  actor uuid,
  at timestamptz not null default now()
);
create index stock_movements_variant_idx on public.stock_movements (variant_id, at desc);
-- Vendidas por talla (private.variant_sold, una vez por talla en admin_market).
create index if not exists order_lines_variant_idx on public.order_lines (variant_id);

-- Tamaño real de cada foto (la recodifica el servidor: WebP, lado largo ≤ 2400 px).
-- La tienda lo usa para reservar su hueco. Las filas antiguas (si las hubiera) quedan sin tamaño.
alter table public.product_images
  add column width integer check (width between 1 and 10000),
  add column height integer check (height between 1 and 10000);

-- -----------------------------------------------------------------------------
-- La tienda pública solo ve lo publicado
-- -----------------------------------------------------------------------------
drop policy products_public_read on public.products;
create policy products_public_read on public.products for select to anon, authenticated
  using (active and status = 'published' and exists (select 1 from public.drops d where d.id = products.drop_id));
drop policy variants_public_read on public.variants;
create policy variants_public_read on public.variants for select to anon, authenticated
  using (active and exists (select 1 from public.products p where p.id = variants.product_id and p.status = 'published'));
drop policy product_images_public_read on public.product_images;
create policy product_images_public_read on public.product_images for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_images.product_id and p.status = 'published'));

-- La vista la ejecuta su dueño (sin RLS): el filtro va dentro. Mismas columnas que antes.
create or replace view public.catalog_variants as
select
  v.id as variant_id, v.sku, v.options, v.price_cents,
  greatest(0, v.stock - private.held(v.id))::integer as available,
  p.id as product_id, p.slug as product_slug, p.name as product_name, p.color,
  d.id as drop_id, d.slug as drop_slug, d.number as drop_number,
  private.drop_open(d) as purchasable,
  a.slug as artwork_slug, a.kind as artwork_kind,
  s.slug as support_slug, s.category as support_category
from public.variants v
join public.products p on p.id = v.product_id
join public.drops d on d.id = p.drop_id
join public.artworks a on a.id = p.artwork_id
join public.supports s on s.id = p.support_id
where v.active and p.active and p.status = 'published' and private.drop_visible(d);

-- Checkout: la misma función de 20261115120000_tienda.sql con un solo cambio,
-- una pieza en borrador o despublicada no se puede comprar (unavailable_variant).
create or replace function public.checkout_create(
  p_request_id uuid, p_items jsonb, p_contact jsonb, p_hold_minutes integer default 30
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_items jsonb;
  v_bad uuid;
  v_items_cents bigint;
  v_zone text;
  v_name text := btrim(coalesce(p_contact ->> 'full_name', ''));
  v_email text := lower(btrim(coalesce(p_contact ->> 'email', '')));
  v_phone text := nullif(btrim(coalesce(p_contact ->> 'phone', '')), '');
  v_line1 text := nullif(btrim(coalesce(p_contact ->> 'address_line1', '')), '');
  v_line2 text := nullif(btrim(coalesce(p_contact ->> 'address_line2', '')), '');
  v_postal text := btrim(coalesce(p_contact ->> 'postal_code', ''));
  v_city text := nullif(btrim(coalesce(p_contact ->> 'city', '')), '');
  v_province text := nullif(btrim(coalesce(p_contact ->> 'province', '')), '');
begin
  if p_request_id is null or p_hold_minutes is null or p_hold_minutes not between 5 and 120 then
    raise exception 'invalid_order' using errcode = '22023';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 20
     or exists (
       select 1 from jsonb_array_elements(p_items) e
       where jsonb_typeof(e) <> 'object'
          or coalesce(e ->> 'variant_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or case when coalesce(e ->> 'quantity', '') ~ '^[0-9]{1,2}$'
                  then (e ->> 'quantity')::integer not between 1 and 10 else true end
     ) then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('variant_id', s.variant_id, 'quantity', s.quantity))
  into v_items
  from (
    select (e ->> 'variant_id')::uuid as variant_id, least(sum((e ->> 'quantity')::integer), 10) as quantity
    from jsonb_array_elements(p_items) e group by 1
  ) s;

  if jsonb_typeof(p_contact) is distinct from 'object'
     or char_length(v_name) not between 1 and 120
     or char_length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or v_phone is null or v_phone !~ '^[0-9 +().-]{6,30}$' then
    raise exception 'invalid_contact' using errcode = '22023';
  end if;
  if v_line1 is null or char_length(v_line1) > 200 or char_length(coalesce(v_line2, '')) > 200
     or v_postal !~ '^[0-9]{5}$' or v_city is null or char_length(v_city) > 120
     or char_length(coalesce(v_province, '')) > 120 then
    raise exception 'invalid_address' using errcode = '22023';
  end if;
  v_zone := private.shipping_zone(v_postal);
  if v_zone is null then
    raise exception 'shipping_zone_unavailable' using errcode = '22023';
  end if;

  -- Reintento con la misma clave: el pedido ya creado.
  select * into v_order from public.orders o where o.request_id = p_request_id;
  if found then
    return private.order_summary(v_order);
  end if;

  -- Freno a acaparar stock sin pagar: como mucho 3 pagos a medias por email.
  if (select count(*) from public.orders o
      where o.email = v_email and o.status = 'pending' and o.reserved_until > now()) >= 3 then
    raise exception 'too_many_pending' using errcode = '22023';
  end if;

  -- Variantes bloqueadas en orden fijo: dos compras de la última unidad se
  -- ponen en fila y la segunda ve la reserva de la primera.
  perform 1 from public.variants v
  where v.id in (select (x ->> 'variant_id')::uuid from jsonb_array_elements(v_items) x)
  order by v.id
  for update;

  -- Doble clic simultáneo con la misma clave: mientras esperábamos el bloqueo,
  -- el otro envío ya creó el pedido.
  select * into v_order from public.orders o where o.request_id = p_request_id;
  if found then
    return private.order_summary(v_order);
  end if;

  select (x ->> 'variant_id')::uuid into v_bad
  from jsonb_array_elements(v_items) x
  where not exists (
    select 1 from public.variants v
    join public.products p on p.id = v.product_id
    join public.drops d on d.id = p.drop_id
    where v.id = (x ->> 'variant_id')::uuid and v.active and p.active and p.status = 'published' and private.drop_open(d)
  )
  limit 1;
  if v_bad is not null then
    raise exception 'unavailable_variant' using errcode = '22023', detail = v_bad::text;
  end if;

  select (x ->> 'variant_id')::uuid into v_bad
  from jsonb_array_elements(v_items) x
  join public.variants v on v.id = (x ->> 'variant_id')::uuid
  where (x ->> 'quantity')::integer > v.stock - private.held(v.id)
  limit 1;
  if v_bad is not null then
    raise exception 'insufficient_stock' using errcode = '22023', detail = v_bad::text;
  end if;

  select coalesce(sum((x ->> 'quantity')::bigint * v.price_cents), 0) into v_items_cents
  from jsonb_array_elements(v_items) x
  join public.variants v on v.id = (x ->> 'variant_id')::uuid;
  if v_items_cents + private.shipping_cents(v_zone, v_items_cents) > 2147483647 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  insert into public.orders (
    request_id, email, full_name, phone, address, zone, items_cents, shipping_cents,
    total_cents, reserved_until
  ) values (
    p_request_id, v_email, v_name, v_phone,
    jsonb_build_object('line1', v_line1, 'line2', v_line2, 'postal_code', v_postal,
                       'city', v_city, 'province', v_province, 'country', 'ES'),
    v_zone, v_items_cents::integer, private.shipping_cents(v_zone, v_items_cents),
    (v_items_cents + private.shipping_cents(v_zone, v_items_cents))::integer,
    now() + make_interval(mins => p_hold_minutes)
  )
  on conflict (request_id) do nothing
  returning * into v_order;
  if v_order.id is null then
    select * into v_order from public.orders o where o.request_id = p_request_id;
    return private.order_summary(v_order);
  end if;

  insert into public.order_lines (order_id, variant_id, sku, product_name, variant_label, quantity, unit_cents, line_cents)
  select v_order.id, v.id, v.sku, p.name,
         coalesce((select string_agg(v.options ->> k.key, ' · ' order by k.ord)
                   from unnest(s.options) with ordinality as k(key, ord)), ''),
         (x ->> 'quantity')::integer, v.price_cents, (x ->> 'quantity')::integer * v.price_cents
  from jsonb_array_elements(v_items) x
  join public.variants v on v.id = (x ->> 'variant_id')::uuid
  join public.products p on p.id = v.product_id
  join public.supports s on s.id = p.support_id;

  insert into public.holds (order_id, variant_id, quantity, expires_at)
  select v_order.id, (x ->> 'variant_id')::uuid, (x ->> 'quantity')::integer, v_order.reserved_until
  from jsonb_array_elements(v_items) x;

  return private.order_summary(v_order);
end;
$$;

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
-- Horas de taller en céntimos: minutos × tarifa / 60, redondeo al par (como labourCents en src/modules/finance/margin.ts).
create or replace function private.labour_cents(p_minutes integer, p_rate integer)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when 2 * ((p_minutes::bigint * p_rate) % 60) > 60
      or (2 * ((p_minutes::bigint * p_rate) % 60) = 60 and ((p_minutes::bigint * p_rate) / 60) % 2 = 1)
    then (p_minutes::bigint * p_rate) / 60 + 1
    else (p_minutes::bigint * p_rate) / 60 end
$$;

-- Unidades vendidas de una talla: pedidos cobrados que descontaron su pieza.
create or replace function private.variant_sold(p_variant uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.quantity), 0)::integer
  from public.order_lines l join public.orders o on o.id = l.order_id
  where l.variant_id = p_variant
    and (o.status in ('paid', 'preparing', 'shipped', 'delivered') or (o.status = 'needs_attention' and o.stock_taken is true))
$$;

-- «M» o «50×70 · Algodón 310 g»: las opciones en el orden del soporte (como variant_label en checkout_create).
create or replace function private.variant_label(p_options jsonb, p_keys text[])
returns text language sql immutable set search_path = '' as $$
  select coalesce((select string_agg(p_options ->> k.key, ' · ' order by k.ord)
                   from unnest(p_keys) with ordinality as k(key, ord) where coalesce(p_options ->> k.key, '') <> ''), '')
$$;

-- Hechos de una pieza para el panel. El estado («en el Market», «agotada»…)
-- se calcula en src/modules/market/domain.ts (pieceState) para que la regla viva en un solo sitio.
create or replace function private.piece_facts(p_product public.products)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_product.id, 'slug', p_product.slug, 'name', p_product.name, 'status', p_product.status, 'active', p_product.active,
    'edition', p_product.edition, 'edition_size', p_product.edition_size, 'show_left', p_product.show_left,
    'description', p_product.description, 'care', p_product.care, 'updated_at', p_product.updated_at,
    'drop', (select jsonb_build_object('id', d.id, 'slug', d.slug, 'number', d.number, 'name', d.name,
                                       'open', private.drop_open(d), 'visible', private.drop_visible(d))
             from public.drops d where d.id = p_product.drop_id),
    'support', (select jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'category', s.category, 'options', to_jsonb(s.options))
                from public.supports s where s.id = p_product.support_id),
    'artwork', (select jsonb_build_object('id', a.id, 'slug', a.slug, 'name', a.name) from public.artworks a where a.id = p_product.artwork_id),
    'cost', (select jsonb_build_object('materials_cents', c.materials_cents, 'minutes', c.minutes, 'packaging_cents', c.packaging_cents)
             from public.product_costs c where c.product_id = p_product.id),
    'image', (select jsonb_build_object('url', i.url, 'alt', i.alt, 'width', i.width, 'height', i.height) from public.product_images i
              where i.product_id = p_product.id order by i.position, i.id limit 1),
    'images_count', (select count(*) from public.product_images i where i.product_id = p_product.id),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'sku', v.sku, 'options', v.options,
        'label', private.variant_label(v.options, (select s.options from public.supports s where s.id = p_product.support_id)),
        'price_cents', v.price_cents, 'stock', v.stock, 'held', private.held(v.id), 'sold', private.variant_sold(v.id), 'active', v.active
      ) order by v.position, v.id)
      from public.variants v where v.product_id = p_product.id), '[]'::jsonb)
  )
$$;

-- Lo que el registro guarda de una pieza (antes/después).
create or replace function private.product_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', p.slug, 'name', p.name, 'status', p.status, 'drop_id', p.drop_id, 'artwork_id', p.artwork_id,
    'support_id', p.support_id, 'edition', p.edition, 'edition_size', p.edition_size, 'show_left', p.show_left,
    'description', p.description, 'care', p.care,
    'materials_cents', c.materials_cents, 'minutes', c.minutes, 'packaging_cents', c.packaging_cents)
  from public.products p left join public.product_costs c on c.product_id = p.id where p.id = p_id
$$;

create or replace function private.variant_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sku', v.sku, 'options', v.options, 'price_cents', v.price_cents, 'stock', v.stock, 'active', v.active)
  from public.variants v where v.id = p_id
$$;

-- ¿Cabe en la edición? Stock de todas las tallas + lo vendido ≤ unidades de la edición.
create or replace function private.edition_room(p_product uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select p.edition_size - (select coalesce(sum(v.stock + private.variant_sold(v.id)), 0)::integer from public.variants v where v.product_id = p.id)
  from public.products p where p.id = p_product
$$;

-- KPIs del Market: piezas publicadas, activas, de un drop abierto y con algo disponible.
-- Mismo cálculo que marketKpis() en src/modules/market/domain.ts (un test lo comprueba).
create or replace function private.market_kpis()
returns jsonb language sql stable security definer set search_path = '' as $$
  with av as (
    select p.id as product_id, v.price_cents, greatest(0, v.stock - private.held(v.id)) as available
    from public.products p
    join public.drops d on d.id = p.drop_id
    join public.variants v on v.product_id = p.id and v.active
    where p.active and p.status = 'published' and private.drop_open(d)
  ), m as (
    select product_id, sum(available) as units, sum(available * price_cents::bigint) as value, bool_or(available = 1) as last
    from av group by product_id having sum(available) > 0
  )
  select jsonb_build_object(
    'market_pieces', (select count(*) from m),
    'market_units', (select coalesce(sum(units), 0) from m),
    'market_value_cents', (select coalesce(sum(value), 0) from m),
    'costed_pieces', (select count(*) from m join public.product_costs c on c.product_id = m.product_id),
    'tied_cost_cents', (select sum(m.units * (c.materials_cents + private.labour_cents(c.minutes, private.workshop_rate())))
                        from m join public.product_costs c on c.product_id = m.product_id),
    'last_unit_pieces', (select count(*) from m where last))
$$;

create or replace function private.market_options()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'drops', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'slug', d.slug, 'number', d.number, 'name', d.name) order by d.number, d.slug)
                       from public.drops d), '[]'::jsonb),
    'supports', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'category', s.category, 'options', to_jsonb(s.options)) order by s.name)
                          from public.supports s), '[]'::jsonb),
    'artworks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slug', a.slug, 'name', a.name) order by a.name)
                          from public.artworks a), '[]'::jsonb),
    'rate_cents', private.workshop_rate())
$$;

-- ¿Puede tocar el catálogo? Para las políticas de Storage (dueño o tienda, activo y con aal2).
create or replace function private.can_manage_catalog()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.staff_role() in ('dueno', 'tienda'), false)
$$;

-- -----------------------------------------------------------------------------
-- Lecturas del panel (dueño y tienda)
-- -----------------------------------------------------------------------------
create or replace function public.admin_market()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return private.market_options() || jsonb_build_object(
    'pieces', coalesce((select jsonb_agg(private.piece_facts(p) order by p.updated_at desc, p.slug) from public.products p), '[]'::jsonb),
    'kpis', private.market_kpis());
end;
$$;

-- Ficha por slug (null si no existe). Con p_slug nulo, solo las listas para «Nueva pieza».
create or replace function public.admin_product(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_p public.products;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_slug is null then
    return private.market_options() || jsonb_build_object('piece', null);
  end if;
  select * into v_p from public.products where slug = p_slug;
  if not found then
    return null;
  end if;
  return private.market_options() || jsonb_build_object('piece', private.piece_facts(v_p) || jsonb_build_object(
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'alt', i.alt, 'position', i.position, 'width', i.width, 'height', i.height) order by i.position, i.id)
                        from public.product_images i where i.product_id = v_p.id), '[]'::jsonb),
    'movements', coalesce((select jsonb_agg(x.j order by x.at desc, x.id desc) from (
                             select m.at, m.id, jsonb_build_object('at', m.at, 'sku', v.sku, 'delta', m.delta, 'stock_after', m.stock_after, 'reason', m.reason,
                                                                   'actor', (select s.name from public.staff s where s.user_id = m.actor)) as j
                             from public.stock_movements m join public.variants v on v.id = m.variant_id
                             where v.product_id = v_p.id order by m.at desc, m.id desc limit 20) x), '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras del panel (dueño y tienda)
-- -----------------------------------------------------------------------------
-- Alta (p_id nulo, nace en borrador) o edición de la ficha y del coste.
-- p_data: slug, name, drop_id, artwork_id, support_id, edition, edition_size,
-- description, care, show_left y cost ({materials_cents, minutes, packaging_cents} o null para quitarlo).
create or replace function public.admin_product_save(p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
  v_slug text := lower(btrim(coalesce(p_data ->> 'slug', '')));
  v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_desc text := btrim(coalesce(p_data ->> 'description', ''));
  v_care text := btrim(coalesce(p_data ->> 'care', ''));
  v_edition text := p_data ->> 'edition';
  v_size integer;
  v_drop uuid;
  v_art uuid;
  v_support uuid;
  v_cost jsonb := p_data -> 'cost';
  v_before jsonb;
  v_id uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if jsonb_typeof(p_data) is distinct from 'object' or coalesce(jsonb_typeof(p_data -> 'show_left'), 'null') not in ('boolean', 'null') then
    raise exception 'invalid_product' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 80 then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if char_length(v_desc) > 2000 or char_length(v_care) > 500 then
    raise exception 'text_too_long' using errcode = '22023';
  end if;
  begin
    v_drop := (p_data ->> 'drop_id')::uuid;
    v_art := (p_data ->> 'artwork_id')::uuid;
    v_support := (p_data ->> 'support_id')::uuid;
    v_size := case when v_edition = 'unica' then 1 else (p_data ->> 'edition_size')::integer end;
  exception when others then
    raise exception 'invalid_product' using errcode = '22023';
  end;
  if not exists (select 1 from public.drops where id = v_drop) or not exists (select 1 from public.artworks where id = v_art)
     or not exists (select 1 from public.supports where id = v_support) then
    raise exception 'invalid_reference' using errcode = '22023';
  end if;
  if v_edition is null or v_edition not in ('unica', 'limitada', 'numerada') or v_size is null or v_size not between 1 and 9999 then
    raise exception 'invalid_edition' using errcode = '22023';
  end if;
  if v_cost is not null and jsonb_typeof(v_cost) <> 'null' and (
       jsonb_typeof(v_cost) <> 'object'
       or coalesce(v_cost ->> 'materials_cents', '') !~ '^[0-9]{1,8}$' or (v_cost ->> 'materials_cents')::bigint > 10000000
       or coalesce(v_cost ->> 'minutes', '') !~ '^[0-9]{1,6}$' or (v_cost ->> 'minutes')::bigint > 100000
       or coalesce(v_cost ->> 'packaging_cents', '') !~ '^[0-9]{1,7}$' or (v_cost ->> 'packaging_cents')::bigint > 1000000) then
    raise exception 'invalid_cost' using errcode = '22023';
  end if;
  if exists (select 1 from public.products where slug = v_slug and id is distinct from p_id) then
    raise exception 'slug_taken' using errcode = '22023';
  end if;

  if p_id is null then
    begin
      insert into public.products (slug, drop_id, artwork_id, support_id, name, description, care, status, edition, edition_size, show_left)
      values (v_slug, v_drop, v_art, v_support, v_name, v_desc, v_care, 'draft', v_edition, v_size, coalesce((p_data ->> 'show_left')::boolean, true))
      returning * into v_p;
    exception when unique_violation then
      -- Dos altas a la vez con la misma URL: la segunda llega aquí, no al exists de arriba.
      raise exception 'slug_taken' using errcode = '22023';
    end;
    v_id := v_p.id;
    v_before := null;
  else
    select * into v_p from public.products where id = p_id for update;
    if not found then
      raise exception 'unknown_product' using errcode = '22023';
    end if;
    v_id := p_id;
    -- La URL de una pieza que ya salió no cambia (enlaces, redes, pedidos).
    if v_slug <> v_p.slug and v_p.status <> 'draft' then
      raise exception 'slug_locked' using errcode = '22023';
    end if;
    -- Las opciones de las tallas dependen del soporte: con tallas, no se cambia.
    if v_support <> v_p.support_id and exists (select 1 from public.variants where product_id = p_id) then
      raise exception 'support_locked' using errcode = '22023';
    end if;
    v_before := private.product_audit_view(p_id);
    begin
      update public.products set slug = v_slug, name = v_name, drop_id = v_drop, artwork_id = v_art, support_id = v_support,
        description = v_desc, care = v_care, edition = v_edition, edition_size = v_size,
        show_left = coalesce((p_data ->> 'show_left')::boolean, show_left), updated_at = now()
      where id = p_id;
    exception when unique_violation then
      raise exception 'slug_taken' using errcode = '22023';
    end;
    -- Bajar las unidades de la edición por debajo de lo que ya hay (stock + vendidas) no cuadra.
    if private.edition_room(p_id) < 0 then
      raise exception 'edition_exceeded' using errcode = '22023';
    end if;
  end if;

  if p_data ? 'cost' then
    if v_cost is null or jsonb_typeof(v_cost) = 'null' then
      delete from public.product_costs where product_id = v_id;
    else
      insert into public.product_costs (product_id, materials_cents, minutes, packaging_cents)
      values (v_id, (v_cost ->> 'materials_cents')::integer, (v_cost ->> 'minutes')::integer, (v_cost ->> 'packaging_cents')::integer)
      on conflict (product_id) do update set materials_cents = excluded.materials_cents, minutes = excluded.minutes,
        packaging_cents = excluded.packaging_cents, updated_at = now();
    end if;
  end if;

  if v_before is null then
    perform private.log('product_create', v_id, private.diff('{}'::jsonb, private.product_audit_view(v_id)));
  else
    perform private.log('product_save', v_id, private.diff(v_before, private.product_audit_view(v_id)));
  end if;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end;
$$;

-- Publicar: sale en la web (si su drop está visible). Hace falta tirada, al menos una talla activa
-- y stock en alguna talla activa: sin stock saldría en el Archivo sellada «VENDIDA» sin haber vendido
-- nada. Lo que se agotó vendiendo sí puede volver (al Archivo, que es verdad). Mismas reglas que
-- publishBlocker() en src/modules/market/domain.ts.
create or replace function public.admin_product_publish(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_p from public.products where id = p_id for update;
  if not found then
    raise exception 'unknown_product' using errcode = '22023';
  end if;
  if v_p.edition is null or not exists (select 1 from public.variants where product_id = p_id and active) then
    raise exception 'publish_incomplete' using errcode = '22023';
  end if;
  if v_p.status = 'published' and v_p.active then
    return;
  end if;
  if not exists (select 1 from public.variants where product_id = p_id and active and stock > 0)
     and not exists (select 1 from public.variants v where v.product_id = p_id and private.variant_sold(v.id) > 0) then
    raise exception 'publish_no_stock' using errcode = '22023';
  end if;
  v_before := private.product_audit_view(p_id);
  update public.products set status = 'published', active = true, updated_at = now() where id = p_id;
  perform private.log('product_publish', p_id, private.diff(v_before, private.product_audit_view(p_id)));
end;
$$;

-- Despublicar: deja de salir en la web (Market y Archivo); los pedidos ya hechos no cambian.
create or replace function public.admin_product_unpublish(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_p from public.products where id = p_id for update;
  if not found then
    raise exception 'unknown_product' using errcode = '22023';
  end if;
  if v_p.status <> 'published' then
    return;
  end if;
  v_before := private.product_audit_view(p_id);
  update public.products set status = 'hidden', updated_at = now() where id = p_id;
  perform private.log('product_unpublish', p_id, private.diff(v_before, private.product_audit_view(p_id)));
end;
$$;

-- Alta (p_id nulo) o edición de una talla. p_data: options ({clave del soporte: valor}),
-- sku, price_cents, active y, solo en el alta, stock (queda como movimiento «Alta de talla»).
create or replace function public.admin_variant_save(p_product uuid, p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
  v_keys text[];
  v_options jsonb;
  v_sku text := upper(btrim(coalesce(p_data ->> 'sku', '')));
  v_price integer;
  v_stock integer;
  v_v public.variants;
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_p from public.products where id = p_product for update;
  if not found then
    raise exception 'unknown_product' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or coalesce(jsonb_typeof(p_data -> 'active'), 'null') not in ('boolean', 'null') then
    raise exception 'invalid_variant' using errcode = '22023';
  end if;
  select s.options into v_keys from public.supports s where s.id = v_p.support_id;
  v_options := p_data -> 'options';
  -- Exactamente las claves del soporte, cada una con un texto corto.
  if jsonb_typeof(v_options) is distinct from 'object'
     or (select count(*) from jsonb_object_keys(v_options)) <> cardinality(v_keys)
     or exists (select 1 from jsonb_each(v_options) e
                where not (e.key = any (v_keys)) or jsonb_typeof(e.value) <> 'string' or char_length(btrim(e.value #>> '{}')) not between 1 and 40) then
    raise exception 'invalid_options' using errcode = '22023';
  end if;
  select jsonb_object_agg(e.key, btrim(e.value #>> '{}')) into v_options from jsonb_each(v_options) e;
  if v_sku !~ '^[A-Z0-9ÑÁÉÍÓÚÜ][A-Z0-9ÑÁÉÍÓÚÜ×._-]{1,59}$' then
    raise exception 'invalid_sku' using errcode = '22023';
  end if;
  if coalesce(p_data ->> 'price_cents', '') !~ '^[0-9]{1,8}$' or (p_data ->> 'price_cents')::bigint not between 1 and 10000000 then
    raise exception 'invalid_price' using errcode = '22023';
  end if;
  v_price := (p_data ->> 'price_cents')::integer;
  if exists (select 1 from public.variants where sku = v_sku and id is distinct from p_id) then
    raise exception 'sku_taken' using errcode = '22023';
  end if;
  if exists (select 1 from public.variants where product_id = p_product and options = v_options and id is distinct from p_id) then
    raise exception 'variant_exists' using errcode = '22023';
  end if;

  if p_id is null then
    if coalesce(p_data ->> 'stock', '0') !~ '^[0-9]{1,5}$' then
      raise exception 'invalid_adjust' using errcode = '22023';
    end if;
    v_stock := coalesce((p_data ->> 'stock')::integer, 0);
    begin
      insert into public.variants (product_id, sku, options, price_cents, stock, active, position)
      values (p_product, v_sku, v_options, v_price, v_stock, coalesce((p_data ->> 'active')::boolean, true),
              (select coalesce(max(position), 0) + 1 from public.variants where product_id = p_product))
      returning * into v_v;
    exception when unique_violation then
      -- El único unique de variants es el SKU (dos altas a la vez con el mismo).
      raise exception 'sku_taken' using errcode = '22023';
    end;
    if v_p.edition_size is not null and private.edition_room(p_product) < 0 then
      raise exception 'edition_exceeded' using errcode = '22023';
    end if;
    if v_stock > 0 then
      insert into public.stock_movements (variant_id, delta, stock_after, reason, actor) values (v_v.id, v_stock, v_stock, 'Alta de talla', auth.uid());
    end if;
    perform private.log('variant_create', v_v.id, private.diff('{}'::jsonb, private.variant_audit_view(v_v.id)) || jsonb_build_object('product_id', p_product));
  else
    select * into v_v from public.variants where id = p_id and product_id = p_product for update;
    if not found then
      raise exception 'unknown_variant' using errcode = '22023';
    end if;
    v_before := private.variant_audit_view(p_id);
    begin
      update public.variants set sku = v_sku, options = v_options, price_cents = v_price,
        active = coalesce((p_data ->> 'active')::boolean, active)
      where id = p_id;
    exception when unique_violation then
      raise exception 'sku_taken' using errcode = '22023';
    end;
    perform private.log('variant_save', p_id, private.diff(v_before, private.variant_audit_view(p_id)) || jsonb_build_object('product_id', p_product));
  end if;
  update public.products set updated_at = now() where id = p_product;
  return v_v.id;
end;
$$;

-- Ajuste de stock con motivo: p_mode 'delta' (sumar o restar) o 'set' (dejarlo en un valor).
-- Nunca por debajo de las reservas vivas (pagos a medias) ni por encima de la edición. Devuelve el stock nuevo.
create or replace function public.admin_stock_adjust(p_variant uuid, p_mode text, p_value integer, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_v public.variants;
  v_p public.products;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_new bigint;
  v_held integer;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_mode is null or p_mode not in ('delta', 'set') or p_value is null or abs(p_value::bigint) > 100000 then
    raise exception 'invalid_adjust' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 3 and 200 then
    raise exception 'adjust_reason' using errcode = '22023';
  end if;
  -- Primero la pieza y luego la talla (el mismo orden que admin_variant_save, sin
  -- interbloqueos): dos ajustes a la vez en tallas distintas no pasan los dos el
  -- límite de la edición. Y la talla, como checkout_create, para leer bien las reservas.
  select * into v_p from public.products where id = (select product_id from public.variants where id = p_variant) for update;
  if not found then
    raise exception 'unknown_variant' using errcode = '22023';
  end if;
  select * into v_v from public.variants where id = p_variant for update;
  if not found then
    raise exception 'unknown_variant' using errcode = '22023';
  end if;
  v_new := case when p_mode = 'set' then p_value else v_v.stock::bigint + p_value end;
  if v_new < 0 then
    raise exception 'invalid_adjust' using errcode = '22023';
  end if;
  v_held := private.held(v_v.id);
  if v_new < v_held then
    raise exception 'below_reserved' using errcode = '22023', detail = v_held::text;
  end if;
  if v_new = v_v.stock then
    return v_v.stock;
  end if;
  update public.variants set stock = v_new::integer where id = p_variant;
  if v_new > v_v.stock and v_p.edition_size is not null and private.edition_room(v_p.id) < 0 then
    raise exception 'edition_exceeded' using errcode = '22023';
  end if;
  insert into public.stock_movements (variant_id, delta, stock_after, reason, actor)
  values (p_variant, (v_new - v_v.stock)::integer, v_new::integer, v_reason, auth.uid());
  update public.products set updated_at = now() where id = v_p.id;
  perform private.log('stock_adjust', p_variant, jsonb_build_object('sku', v_v.sku, 'product_id', v_p.id,
    'stock', jsonb_build_object('antes', v_v.stock, 'despues', v_new), 'motivo', left(v_reason, 80)));
  return v_new::integer;
end;
$$;

-- Fotos: URL pública del bucket «productos» (la sube el servidor con la sesión del
-- usuario, ya recodificada en WebP), en la carpeta de ESTA pieza y con nombre uuid;
-- tamaño en px y texto alternativo obligatorios. Como mucho 12.
create or replace function public.admin_product_image_add(p_product uuid, p_url text, p_alt text, p_width integer, p_height integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_alt text := btrim(coalesce(p_alt, ''));
  v_id uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform 1 from public.products where id = p_product for update;
  if not found then
    raise exception 'unknown_product' using errcode = '22023';
  end if;
  if coalesce(p_url, '') !~ ('^https://[a-z0-9.-]+(:[0-9]{2,5})?/storage/v1/object/public/productos/' || p_product::text
                             || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
     or char_length(p_url) > 500 or p_width is null or p_height is null
     or p_width not between 1 and 10000 or p_height not between 1 and 10000 then
    raise exception 'invalid_image' using errcode = '22023';
  end if;
  if char_length(v_alt) not between 1 and 200 then
    raise exception 'alt_required' using errcode = '22023';
  end if;
  if (select count(*) from public.product_images where product_id = p_product) >= 12 then
    raise exception 'too_many_images' using errcode = '22023';
  end if;
  insert into public.product_images (product_id, url, alt, position, width, height)
  values (p_product, p_url, v_alt, (select coalesce(max(position), -1) + 1 from public.product_images where product_id = p_product), p_width, p_height)
  returning id into v_id;
  update public.products set updated_at = now() where id = p_product;
  perform private.log('product_image_add', p_product, jsonb_build_object('imagen', v_id, 'url', p_url, 'alt', left(v_alt, 80), 'width', p_width, 'height', p_height));
  return v_id;
end;
$$;

-- Quita la foto y devuelve su URL (el servidor borra el archivo de Storage). Las demás se renumeran.
create or replace function public.admin_product_image_remove(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_i public.product_images;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_i from public.product_images where id = p_id;
  if not found then
    raise exception 'unknown_image' using errcode = '22023';
  end if;
  perform 1 from public.products where id = v_i.product_id for update;
  delete from public.product_images where id = p_id;
  update public.product_images i set position = x.n - 1
  from (select id, row_number() over (order by position, id) as n from public.product_images where product_id = v_i.product_id) x
  where i.id = x.id;
  update public.products set updated_at = now() where id = v_i.product_id;
  perform private.log('product_image_remove', v_i.product_id, jsonb_build_object('imagen', p_id, 'url', v_i.url, 'alt', left(v_i.alt, 80)));
  return v_i.url;
end;
$$;

-- Nuevo orden de las fotos (todas las de la pieza, sin repetir). La primera es la portada.
create or replace function public.admin_product_image_reorder(p_product uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform 1 from public.products where id = p_product for update;
  if not found then
    raise exception 'unknown_product' using errcode = '22023';
  end if;
  if p_ids is null or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or (select coalesce(array_agg(id order by id), '{}') from public.product_images where product_id = p_product)
        is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(p_ids) x) then
    raise exception 'invalid_order' using errcode = '22023';
  end if;
  select to_jsonb(array_agg(id order by position, id)) into v_before from public.product_images where product_id = p_product;
  update public.product_images i set position = x.n - 1
  from unnest(p_ids) with ordinality as x(id, n) where i.id = x.id;
  update public.products set updated_at = now() where id = p_product;
  perform private.log('product_image_reorder', p_product, jsonb_build_object('orden', jsonb_build_object('antes', v_before, 'despues', to_jsonb(p_ids))));
end;
$$;

-- -----------------------------------------------------------------------------
-- Fotos en Supabase Storage: bucket público «productos». Público quiere decir que
-- cada foto se descarga por su URL (/storage/v1/object/public/…) sin ninguna
-- política; por eso NO hay lectura para anon: con ella cualquiera listaría el
-- bucket con la clave pública y vería las fotos de borradores y de drops sin
-- anunciar. Listar, subir y borrar: solo el equipo con rol dueño o tienda y
-- segundo factor (Storage necesita ver la fila para borrarla). Sin política de
-- cambio: nadie sobrescribe una foto subida (la subida va con upsert: false).
-- Solo WebP de hasta 4 MB con nombre <uuid de la pieza>/<uuid>.webp: el servidor
-- recodifica cada foto (sin metadatos) antes de subirla (src/modules/market/images.ts).
-- En una base sin Storage (pruebas) esta parte se salta.
-- -----------------------------------------------------------------------------
do $storage$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('productos', 'productos', true, 4194304, array['image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists productos_read on storage.objects';
    execute 'drop policy if exists productos_list on storage.objects';
    execute 'drop policy if exists productos_insert on storage.objects';
    execute 'drop policy if exists productos_update on storage.objects';
    execute 'drop policy if exists productos_delete on storage.objects';
    execute $p$create policy productos_list on storage.objects for select to authenticated
      using (bucket_id = 'productos' and private.can_manage_catalog())$p$;
    execute $p$create policy productos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'productos' and private.can_manage_catalog()
        and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')$p$;
    execute $p$create policy productos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'productos' and private.can_manage_catalog())$p$;
  end if;
end;
$storage$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS
-- -----------------------------------------------------------------------------
alter table public.product_costs enable row level security;
alter table public.stock_movements enable row level security;
revoke all on public.product_costs, public.stock_movements from anon, authenticated;

revoke all on function public.admin_market(), public.admin_product(text), public.admin_product_save(uuid, jsonb),
  public.admin_product_publish(uuid), public.admin_product_unpublish(uuid), public.admin_variant_save(uuid, uuid, jsonb),
  public.admin_stock_adjust(uuid, text, integer, text), public.admin_product_image_add(uuid, text, text, integer, integer),
  public.admin_product_image_remove(uuid), public.admin_product_image_reorder(uuid, uuid[])
  from public, anon;
grant execute on function public.admin_market(), public.admin_product(text), public.admin_product_save(uuid, jsonb),
  public.admin_product_publish(uuid), public.admin_product_unpublish(uuid), public.admin_variant_save(uuid, uuid, jsonb),
  public.admin_stock_adjust(uuid, text, integer, text), public.admin_product_image_add(uuid, text, text, integer, integer),
  public.admin_product_image_remove(uuid), public.admin_product_image_reorder(uuid, uuid[])
  to authenticated;

revoke all on function private.labour_cents(integer, integer), private.variant_sold(uuid), private.variant_label(jsonb, text[]),
  private.piece_facts(public.products), private.product_audit_view(uuid), private.variant_audit_view(uuid), private.edition_room(uuid),
  private.market_kpis(), private.market_options(), private.can_manage_catalog()
  from public, anon, authenticated;
-- Solo para las políticas de Storage: responde si quien llama es del equipo con rol dueño o tienda.
grant execute on function private.can_manage_catalog() to authenticated;

-- checkout_create se ha vuelto a crear: los mismos permisos que en la migración de la tienda.
revoke all on function public.checkout_create(uuid, jsonb, jsonb, integer) from public, anon, authenticated;
grant execute on function public.checkout_create(uuid, jsonb, jsonb, integer) to service_role;
