-- =============================================================================
-- SOAPBRXND · panel · Colecciones y drops (06) + ventas del Inicio (01)
-- Fases por fecha (borrador, anunciado, llave, abierto, agotado, archivo),
-- lotes de llaves de acceso anticipado (el servidor genera los códigos y la base
-- solo guarda su HMAC con un secreto que no tiene; los códigos se ven una vez,
-- al generarlos), canje en el servidor con freno por sesión y por red (huellas
-- HMAC, se borran a las 24 h; sin tope global), permisos de compra para la fase
-- «llave» en checkout_create, lista de espera pública con doble opt-in (pendiente
-- de confirmar 48 h; solo al confirmar entra en la lista y deja la prueba en el
-- CRM), baja con un clic y desde el panel, purga programable, borrador del aviso
-- (no se envía nada), exportación auditada y ventas del Inicio.
-- Panel: dueño y tienda. Tienda pública: solo service_role (servidor).
-- Diseño: canvas «SOAPBRXND · Back-office y CRM», pantallas 01 y 06.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
-- Lote de llaves: «ST-TIKTOK», de un drop, para un canal; N llaves con los mismos usos y caducidad.
create table public.drop_key_batches (
  id uuid primary key default gen_random_uuid(),
  drop_id uuid not null references public.drops (id),
  name text not null check (name ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and char_length(name) between 2 and 40),
  channel text not null check (char_length(channel) between 1 and 40),
  uses_per_key integer not null check (uses_per_key between 1 and 1000),
  key_count integer not null check (key_count between 1 and 500),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (drop_id, name)
);
alter table public.drop_keys add column batch_id uuid references public.drop_key_batches (id);
create index drop_keys_batch_idx on public.drop_keys (batch_id);
create index drop_keys_drop_idx on public.drop_keys (drop_id);

-- Permiso de compra que da una llave canjeada: el servidor guarda el token en una
-- cookie httpOnly y aquí solo vive su hash. Caduca al abrir el drop o a las 24 h.
create table public.drop_key_grants (
  id uuid primary key default gen_random_uuid(),
  drop_id uuid not null references public.drops (id),
  key_id uuid not null references public.drop_keys (id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index drop_key_grants_drop_idx on public.drop_key_grants (drop_id, expires_at);
create index drop_key_grants_key_idx on public.drop_key_grants (key_id);

-- Intentos de canje: freno a probar códigos. Huellas HMAC (con un secreto que
-- solo tiene el servidor) de la sesión del navegador y de la red (IPv4 o /64 de
-- IPv6): la base nunca ve una IP. Se borran a las 24 h.
create table public.drop_key_attempts (
  id bigint generated always as identity primary key,
  session_hash text not null check (session_hash ~ '^[0-9a-f]{64}$'),
  net_hash text not null check (net_hash ~ '^[0-9a-f]{64}$'),
  drop_id uuid,
  ok boolean not null,
  at timestamptz not null default now()
);
create index drop_key_attempts_session_idx on public.drop_key_attempts (session_hash, at);
create index drop_key_attempts_net_idx on public.drop_key_attempts (net_hash, at);
create index drop_key_attempts_at_idx on public.drop_key_attempts (at);

-- Borrador del aviso a la lista de espera. En esta fase NO se envía nada.
create table public.drop_notices (
  drop_id uuid primary key references public.drops (id),
  subject text not null check (char_length(subject) between 1 and 120),
  scheduled_for timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Prueba del consentimiento de la lista de espera: «avisarte de este drop» (no
-- son correos en general; eso sigue siendo «comunicaciones», casilla aparte).
alter table public.customer_consents drop constraint customer_consents_purpose_check;
alter table public.customer_consents add constraint customer_consents_purpose_check
  check (purpose in ('comunicaciones', 'avisarte de este drop'));
alter table public.customer_consents add column drop_id uuid references public.drops (id);

-- Lista de espera con doble opt-in: «Avísame» deja aquí la petición, pendiente
-- de confirmar. Solo al abrir el enlace del correo (token aleatorio de un solo
-- uso; aquí, su SHA-256) pasa a public.waitlist con la prueba en el CRM. Lo
-- pendiente no cuenta en cifras ni exportaciones y se borra a las 48 h.
-- El id se conserva al confirmar (el enlace de baja firmado lo usa).
create table public.waitlist_pending (
  id uuid primary key default gen_random_uuid(),
  drop_id uuid not null references public.drops (id),
  email text not null check (email = lower(email) and char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  wording text not null check (char_length(wording) between 1 and 500),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (drop_id, email)
);
create index waitlist_pending_expires_idx on public.waitlist_pending (expires_at);

-- Freno de «Avísame» (cada alta manda un correo): por red y por email, con
-- huellas HMAC que calcula el servidor. Sin tope global. Se borran a las 24 h.
create table public.waitlist_attempts (
  id bigint generated always as identity primary key,
  net_hash text not null check (net_hash ~ '^[0-9a-f]{64}$'),
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index waitlist_attempts_net_idx on public.waitlist_attempts (net_hash, at);
create index waitlist_attempts_email_idx on public.waitlist_attempts (email_hash, at);
create index waitlist_attempts_at_idx on public.waitlist_attempts (at);

-- Purga de las listas de drops archivados.
create index waitlist_drop_idx on public.waitlist (drop_id);

-- -----------------------------------------------------------------------------
-- Reglas en la base
-- -----------------------------------------------------------------------------
-- ¿Queda algo a la venta del drop? Lo mismo que mira la tienda (piezas publicadas y tallas activas).
create or replace function private.drop_sold_out(p_drop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.variants v join public.products p on p.id = v.product_id
    where p.drop_id = p_drop and p.active and p.status = 'published' and v.active and v.stock - private.held(v.id) > 0)
$$;

-- Fase en un instante. La misma regla que dropPhase() en src/modules/catalog/domain.ts.
create or replace function private.drop_phase(p_drop public.drops, p_sold_out boolean)
returns text language sql stable set search_path = '' as $$
  select case
    when p_drop.draft then 'borrador'
    when p_drop.archived_at is not null and p_drop.archived_at <= now() then 'archivo'
    when p_drop.opens_at is not null and p_drop.opens_at <= now() then case when p_sold_out then 'agotado' else 'abierto' end
    when p_drop.key_opens_at is not null and p_drop.key_opens_at <= now() then 'llave'
    when p_drop.announce_at is not null and p_drop.announce_at <= now() then 'anunciado'
    else 'borrador' end
$$;

create or replace function private.drop_key_phase(p_drop public.drops)
returns boolean language sql stable set search_path = '' as $$
  select private.drop_phase(p_drop, false) = 'llave'
$$;

-- Orden de las fechas. Las mismas reglas que dropDatesError() en src/modules/drops/domain.ts.
create or replace function private.drop_dates_error(p_draft boolean, p_announce timestamptz, p_key timestamptz, p_open timestamptz, p_archive timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_key is not null and p_announce is null then 'key_needs_announce'
    when p_key is not null and p_open is null then 'key_needs_open'
    when p_archive is not null and p_open is null then 'archive_needs_open'
    when (p_announce > p_key) or (p_announce > p_open) or (p_key >= p_open) or (p_open >= p_archive) then 'dates_order'
    when not p_draft and p_announce is null and p_open is null then 'publish_needs_date'
  end
$$;

-- SHA-256 en hex de un token aleatorio de 256 bits (permisos de compra, enlaces
-- de confirmar). Con esa entropía no hace falta secreto. Los códigos de llave NO
-- pasan por aquí: llegan ya como HMAC del servidor (src/modules/drops/secure.ts).
create or replace function private.token_hash(p_value text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_value, 'UTF8')), 'hex')
$$;

-- ¿Tiene forma de huella (64 hex)?
create or replace function private.is_hex64(p_value text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_value ~ '^[0-9a-f]{64}$', false)
$$;

-- Token del permiso de compra: 64 caracteres hex de dos uuid aleatorios.
create or replace function private.new_grant_token()
returns text language sql volatile set search_path = '' as $$
  select encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'hex')
$$;

-- Hechos de un drop para el panel (lista y ficha).
create or replace function private.drop_facts(p_drop public.drops)
returns jsonb language sql stable security definer set search_path = '' as $$
  with pv as (
    select v.id, v.price_cents, v.active and p.active and p.status = 'published' as live, greatest(0, v.stock - private.held(v.id)) as available
    from public.variants v join public.products p on p.id = v.product_id where p.drop_id = p_drop.id
  ), sold as (
    select l.line_cents, l.quantity, o.total_cents, o.refunded_cents
    from public.order_lines l join public.orders o on o.id = l.order_id
    where l.variant_id in (select id from pv)
      and (o.status in ('paid', 'preparing', 'shipped', 'delivered') or (o.status = 'needs_attention' and o.stock_taken is true))
  )
  select jsonb_build_object(
    'id', p_drop.id, 'slug', p_drop.slug, 'number', p_drop.number, 'name', p_drop.name, 'copy', p_drop.copy, 'draft', p_drop.draft,
    'announce_at', p_drop.announce_at, 'key_opens_at', p_drop.key_opens_at, 'opens_at', p_drop.opens_at, 'archived_at', p_drop.archived_at,
    'created_at', p_drop.created_at,
    'sold_out', private.drop_sold_out(p_drop.id),
    'phase', private.drop_phase(p_drop, private.drop_sold_out(p_drop.id)),
    -- Solo lo que se puede vender: piezas publicadas (como drop_sold_out y la tienda).
    'pieces', (select count(*) from public.products p where p.drop_id = p_drop.id and p.active and p.status = 'published'),
    'units_available', (select coalesce(sum(available), 0) from pv where live),
    'potential_cents', (select coalesce(sum(available * price_cents::bigint), 0) from pv where live),
    'units_sold', (select coalesce(sum(quantity), 0) from sold),
    -- Neto de reembolsos parciales, repartidos por línea (un reembolso total deja el pedido «refunded» y no cuenta).
    'revenue_cents', (select coalesce(sum(line_cents - (refunded_cents::bigint * line_cents) / nullif(total_cents, 0)), 0) from sold),
    'waitlist_consent', (select count(*) from public.waitlist w where w.drop_id = p_drop.id and w.consent),
    'waitlist_total', (select count(*) from public.waitlist w where w.drop_id = p_drop.id),
    'keys_used', (select coalesce(sum(k.uses), 0) from public.drop_keys k left join public.drop_key_batches b on b.id = k.batch_id
                  where k.drop_id = p_drop.id and b.revoked_at is null),
    'keys_total', (select coalesce(sum(k.max_uses), 0) from public.drop_keys k left join public.drop_key_batches b on b.id = k.batch_id
                   where k.drop_id = p_drop.id and b.revoked_at is null),
    'notice', (select jsonb_build_object('subject', n.subject, 'scheduled_for', n.scheduled_for, 'updated_at', n.updated_at)
               from public.drop_notices n where n.drop_id = p_drop.id)
  )
$$;

create or replace function private.drop_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', d.slug, 'number', d.number, 'name', d.name, 'copy', d.copy, 'draft', d.draft,
    'announce_at', d.announce_at, 'key_opens_at', d.key_opens_at, 'opens_at', d.opens_at, 'archived_at', d.archived_at)
  from public.drops d where d.id = p_id
$$;

-- -----------------------------------------------------------------------------
-- Lecturas del panel (dueño y tienda)
-- -----------------------------------------------------------------------------
create or replace function public.admin_drops()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return jsonb_build_object('drops', coalesce((select jsonb_agg(private.drop_facts(d) order by d.number desc, d.slug) from public.drops d), '[]'::jsonb));
end;
$$;

-- Ficha por slug (null si no existe): hechos, lotes de llaves (sin códigos) y piezas.
create or replace function public.admin_drop(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_d public.drops;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_d from public.drops where slug = p_slug;
  if not found then
    return null;
  end if;
  return private.drop_facts(v_d) || jsonb_build_object(
    'batches', coalesce((select jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'channel', b.channel, 'uses_per_key', b.uses_per_key, 'key_count', b.key_count,
        'used', (select coalesce(sum(k.uses), 0) from public.drop_keys k where k.batch_id = b.id),
        'total', (select coalesce(sum(k.max_uses), 0) from public.drop_keys k where k.batch_id = b.id),
        'expires_at', b.expires_at, 'revoked_at', b.revoked_at, 'created_at', b.created_at) order by b.created_at, b.name)
      from public.drop_key_batches b where b.drop_id = v_d.id), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('slug', p.slug, 'name', p.name, 'status', p.status) order by p.name)
      from public.products p where p.drop_id = v_d.id and p.active), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras del panel (dueño y tienda)
-- -----------------------------------------------------------------------------
-- Alta (p_id nulo) o edición. p_data: name, number, slug, copy, draft y las cuatro fechas (ISO o null).
create or replace function public.admin_drop_save(p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_d public.drops;
  v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_number text := btrim(coalesce(p_data ->> 'number', ''));
  v_slug text := lower(btrim(coalesce(p_data ->> 'slug', '')));
  v_copy text := btrim(coalesce(p_data ->> 'copy', ''));
  v_draft boolean;
  v_a timestamptz; v_k timestamptz; v_o timestamptz; v_x timestamptz;
  v_err text;
  v_before jsonb;
  v_id uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if jsonb_typeof(p_data) is distinct from 'object' or coalesce(jsonb_typeof(p_data -> 'draft'), 'null') not in ('boolean', 'null') then
    raise exception 'invalid_drop' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_number !~ '^[0-9]{2,3}$' then
    raise exception 'invalid_number' using errcode = '22023';
  end if;
  -- «nueva» choca con la ruta /panel/colecciones/nueva.
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 60 or v_slug = 'nueva' then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if char_length(v_copy) > 600 then
    raise exception 'text_too_long' using errcode = '22023';
  end if;
  begin
    v_a := nullif(p_data ->> 'announce_at', '')::timestamptz;
    v_k := nullif(p_data ->> 'key_opens_at', '')::timestamptz;
    v_o := nullif(p_data ->> 'opens_at', '')::timestamptz;
    v_x := nullif(p_data ->> 'archived_at', '')::timestamptz;
  exception when others then
    raise exception 'invalid_drop' using errcode = '22023';
  end;
  v_draft := coalesce((p_data ->> 'draft')::boolean, true);
  v_err := private.drop_dates_error(v_draft, v_a, v_k, v_o, v_x);
  if v_err is not null then
    raise exception '%', v_err using errcode = '22023';
  end if;
  if exists (select 1 from public.drops where slug = v_slug and id is distinct from p_id) then
    raise exception 'slug_taken' using errcode = '22023';
  end if;
  if exists (select 1 from public.drops where number = v_number and id is distinct from p_id) then
    raise exception 'number_taken' using errcode = '22023';
  end if;

  if p_id is null then
    begin
      insert into public.drops (slug, number, name, copy, draft, announce_at, key_opens_at, opens_at, archived_at)
      values (v_slug, v_number, v_name, v_copy, v_draft, v_a, v_k, v_o, v_x)
      returning id into v_id;
    exception when unique_violation then
      raise exception 'slug_taken' using errcode = '22023';
    end;
    perform private.log('drop_create', v_id, private.diff('{}'::jsonb, private.drop_audit_view(v_id)));
  else
    select * into v_d from public.drops where id = p_id for update;
    if not found then
      raise exception 'unknown_drop' using errcode = '22023';
    end if;
    -- La URL de un drop que ya se ve (redes, enlaces, pedidos) no cambia.
    if v_slug <> v_d.slug and private.drop_visible(v_d) then
      raise exception 'slug_locked' using errcode = '22023';
    end if;
    v_before := private.drop_audit_view(p_id);
    begin
      update public.drops set slug = v_slug, number = v_number, name = v_name, copy = v_copy, draft = v_draft,
        announce_at = v_a, key_opens_at = v_k, opens_at = v_o, archived_at = v_x
      where id = p_id;
    exception when unique_violation then
      raise exception 'slug_taken' using errcode = '22023';
    end;
    v_id := p_id;
    perform private.log('drop_save', v_id, private.diff(v_before, private.drop_audit_view(v_id)));
  end if;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end;
$$;

-- «Pasar a Archivo»: solo un drop que ya abrió. Idempotente.
create or replace function public.admin_drop_archive(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_d public.drops;
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_d from public.drops where id = p_id for update;
  if not found then
    raise exception 'unknown_drop' using errcode = '22023';
  end if;
  if v_d.archived_at is not null and v_d.archived_at <= now() then
    return;
  end if;
  if v_d.draft or v_d.opens_at is null or v_d.opens_at > now() then
    raise exception 'archive_not_open' using errcode = '22023';
  end if;
  v_before := private.drop_audit_view(p_id);
  update public.drops set archived_at = now() where id = p_id;
  perform private.log('drop_archive', p_id, private.diff(v_before, private.drop_audit_view(p_id)));
end;
$$;

-- Registra un lote. p_data: name, channel, uses_per_key, expires_at (ISO o null) y
-- hashes: las huellas HMAC-SHA256 de los códigos, que genera y calcula el servidor
-- con su secreto (DROP_KEY_SECRET). La base nunca ve un código ni el secreto.
-- El registro apunta el lote, el canal y cuántas (antes/después), nunca un código.
create or replace function public.admin_drop_keys_generate(p_drop uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_d public.drops;
  v_name text := upper(btrim(coalesce(p_data ->> 'name', '')));
  v_channel text := btrim(coalesce(p_data ->> 'channel', ''));
  v_uses integer;
  v_count integer;
  v_expires timestamptz;
  v_batch uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_d from public.drops where id = p_drop for update;
  if not found then
    raise exception 'unknown_drop' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_data -> 'hashes') is distinct from 'array'
     or coalesce(p_data ->> 'uses_per_key', '') !~ '^[0-9]{1,4}$' then
    raise exception 'invalid_batch' using errcode = '22023';
  end if;
  v_uses := (p_data ->> 'uses_per_key')::integer;
  v_count := jsonb_array_length(p_data -> 'hashes');
  begin
    v_expires := nullif(p_data ->> 'expires_at', '')::timestamptz;
  exception when others then
    raise exception 'invalid_batch' using errcode = '22023';
  end;
  if v_name !~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' or char_length(v_name) not between 2 and 40 or char_length(v_channel) not between 1 and 40
     or v_uses not between 1 and 1000 or v_count not between 1 and 500 or v_expires <= now()
     or exists (select 1 from jsonb_array_elements(p_data -> 'hashes') e where jsonb_typeof(e) <> 'string' or not private.is_hex64(e #>> '{}'))
     or (select count(distinct e #>> '{}') from jsonb_array_elements(p_data -> 'hashes') e) <> v_count then
    raise exception 'invalid_batch' using errcode = '22023';
  end if;
  if v_d.archived_at is not null and v_d.archived_at <= now() then
    raise exception 'drop_archived' using errcode = '22023';
  end if;
  -- Una llave solo sirve en la fase «llave»: sin ella (o ya pasada), no hay lote.
  if v_d.key_opens_at is null or (v_d.opens_at is not null and v_d.opens_at <= now()) then
    raise exception 'no_key_phase' using errcode = '22023';
  end if;
  if exists (select 1 from public.drop_key_batches where drop_id = p_drop and name = v_name) then
    raise exception 'batch_taken' using errcode = '22023';
  end if;
  insert into public.drop_key_batches (drop_id, name, channel, uses_per_key, key_count, expires_at, created_by)
  values (p_drop, v_name, v_channel, v_uses, v_count, v_expires, auth.uid())
  returning id into v_batch;
  begin
    insert into public.drop_keys (drop_id, batch_id, code_hash, max_uses, expires_at)
    select p_drop, v_batch, e #>> '{}', v_uses, v_expires from jsonb_array_elements(p_data -> 'hashes') e;
  exception when unique_violation then
    -- Un código repetido (casi imposible con 50 bits): no se crea nada y el servidor lo vuelve a intentar.
    raise exception 'key_collision' using errcode = '22023';
  end;
  perform private.log('drop_keys_generate', v_batch, private.diff('{}'::jsonb, jsonb_build_object('drop', p_drop, 'lote', v_name,
    'canal', v_channel, 'llaves', v_count, 'usos_por_llave', v_uses, 'caduca', v_expires)));
  return jsonb_build_object('batch_id', v_batch, 'name', v_name, 'keys', v_count);
end;
$$;

-- Revoca un lote: sus llaves dejan de valer y los permisos que dieron caducan ya.
create or replace function public.admin_drop_key_batch_revoke(p_batch uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_b public.drop_key_batches;
  v_grants integer;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_b from public.drop_key_batches where id = p_batch for update;
  if not found then
    raise exception 'unknown_batch' using errcode = '22023';
  end if;
  if v_b.revoked_at is not null then
    return;
  end if;
  update public.drop_key_batches set revoked_at = now() where id = p_batch;
  update public.drop_key_grants g set expires_at = now()
  where g.expires_at > now() and g.key_id in (select k.id from public.drop_keys k where k.batch_id = p_batch);
  get diagnostics v_grants = row_count;
  perform private.log('drop_key_batch_revoke', p_batch,
    private.diff(jsonb_build_object('revoked_at', null, 'permisos_vigentes', v_grants), jsonb_build_object('revoked_at', now(), 'permisos_vigentes', 0))
    || jsonb_build_object('drop', v_b.drop_id, 'lote', v_b.name));
end;
$$;

-- Borrador del aviso a la lista de espera (asunto y fecha prevista). No envía nada.
create or replace function public.admin_drop_notice_save(p_drop uuid, p_subject text, p_scheduled_for timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_subject text := btrim(coalesce(p_subject, ''));
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if not exists (select 1 from public.drops where id = p_drop) then
    raise exception 'unknown_drop' using errcode = '22023';
  end if;
  if char_length(v_subject) not between 1 and 120 then
    raise exception 'invalid_notice' using errcode = '22023';
  end if;
  select jsonb_build_object('subject', subject, 'scheduled_for', scheduled_for) into v_before from public.drop_notices where drop_id = p_drop;
  insert into public.drop_notices (drop_id, subject, scheduled_for, updated_by, updated_at)
  values (p_drop, v_subject, p_scheduled_for, auth.uid(), now())
  on conflict (drop_id) do update set subject = excluded.subject, scheduled_for = excluded.scheduled_for,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.log('drop_notice_save', p_drop, private.diff(v_before, jsonb_build_object('subject', v_subject, 'scheduled_for', p_scheduled_for)));
end;
$$;

-- Exportar la lista de espera de un drop: solo quien dio su consentimiento. El
-- registro guarda cuántas filas, no quiénes.
create or replace function public.admin_waitlist_export(p_drop uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if not exists (select 1 from public.drops where id = p_drop) then
    raise exception 'unknown_drop' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('email', lower(btrim(w.email)), 'created_at', w.created_at) order by w.created_at, w.email), '[]'::jsonb)
  into v_rows from public.waitlist w where w.drop_id = p_drop and w.consent;
  perform private.log('waitlist_export', p_drop, jsonb_build_object('filas', jsonb_array_length(v_rows)));
  return v_rows;
end;
$$;

-- Ventas del Inicio por día de Madrid: lo cobrado en la tienda neto de reembolsos
-- (por el día en que se cobró) y lo cobrado en customs (fase «cobrado»). Desde el
-- primer día del mes de hace 12 meses. Las cuentas se hacen en src/modules/orders/sales.ts.
create or replace function public.admin_home_sales()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_from date := (date_trunc('month', (now() at time zone 'Europe/Madrid')::date) - interval '12 months')::date;
begin
  perform private.require_role(array['dueno', 'tienda']);
  return jsonb_build_object('today', to_char(v_today, 'YYYY-MM-DD'), 'days', coalesce((
    select jsonb_agg(jsonb_build_object('d', to_char(x.d, 'YYYY-MM-DD'), 'shop_cents', x.shop, 'orders', x.n, 'customs_cents', x.customs) order by x.d)
    from (
      select d, sum(shop)::bigint as shop, sum(n)::integer as n, sum(customs)::bigint as customs from (
        select (o.paid_at at time zone 'Europe/Madrid')::date as d, coalesce(o.paid_amount_cents, 0) - o.refunded_cents as shop,
               case when coalesce(o.paid_amount_cents, 0) - o.refunded_cents > 0 then 1 else 0 end as n, 0 as customs
        from public.orders o
        where o.paid_at is not null and o.status not in ('pending', 'expired', 'cancelled')
          and (o.paid_at at time zone 'Europe/Madrid')::date >= v_from
        union all
        select (c.paid_at at time zone 'Europe/Madrid')::date, 0, 0, coalesce(c.quote_cents, 0)
        from public.customs c
        where c.stage = 'cobrado' and c.paid_at is not null and (c.paid_at at time zone 'Europe/Madrid')::date >= v_from
      ) u group by d
    ) x), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Tienda pública (solo el servidor, con la clave de servicio)
-- -----------------------------------------------------------------------------
-- Canjear una llave. Todo llega ya como huella HMAC que calcula el servidor con
-- sus secretos: p_code_hash (el código, DROP_KEY_SECRET), p_session (la sesión
-- del navegador) y p_net (la red: IPv4 o /64 de IPv6), estas dos con RATE_LIMIT_SECRET.
-- Devuelve {ok, token, expires_at} o {ok: false, error}: key_invalid, key_expired,
-- key_used_up, not_key_phase o rate_limited. No lanza en los fallos que cuentan como
-- intento, para que el intento quede apuntado (un raise desharía el apunte).
-- Freno: 10 fallos en una hora por sesión y 10 por red. Sin tope global: con 50
-- bits por código, probar a ciegas no compensa, y un tope global lo podría agotar
-- cualquiera para dejar fuera a todo el mundo. Los intentos se borran a las 24 h.
create or replace function public.drop_key_redeem(p_drop uuid, p_code_hash text, p_session text, p_net text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_d public.drops;
  v_k public.drop_keys;
  v_b public.drop_key_batches;
  v_token text;
  v_expires timestamptz;
begin
  if not private.is_hex64(p_session) or not private.is_hex64(p_net) then
    raise exception 'invalid_session' using errcode = '22023';
  end if;
  if not private.is_hex64(p_code_hash) then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  -- Un canje a la vez por sesión y por red, para que el freno cuente bien (siempre en este orden).
  perform pg_advisory_xact_lock(hashtext('drop_key_redeem:s:' || p_session));
  perform pg_advisory_xact_lock(hashtext('drop_key_redeem:n:' || p_net));
  delete from public.drop_key_attempts where at < now() - interval '24 hours';
  if (select count(*) from public.drop_key_attempts where session_hash = p_session and not ok and at > now() - interval '1 hour') >= 10
     or (select count(*) from public.drop_key_attempts where net_hash = p_net and not ok and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  select * into v_d from public.drops where id = p_drop;
  if not found or not private.drop_key_phase(v_d) then
    return jsonb_build_object('ok', false, 'error', 'not_key_phase');
  end if;

  select * into v_k from public.drop_keys where code_hash = p_code_hash and drop_id = p_drop for update;
  if v_k.id is null then
    insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok) values (p_session, p_net, p_drop, false);
    return jsonb_build_object('ok', false, 'error', 'key_invalid');
  end if;
  select * into v_b from public.drop_key_batches where id = v_k.batch_id;
  if v_b.revoked_at is not null or (v_k.expires_at is not null and v_k.expires_at <= now()) then
    insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok) values (p_session, p_net, p_drop, false);
    return jsonb_build_object('ok', false, 'error', 'key_expired');
  end if;
  if v_k.uses >= v_k.max_uses then
    insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok) values (p_session, p_net, p_drop, false);
    return jsonb_build_object('ok', false, 'error', 'key_used_up');
  end if;

  update public.drop_keys set uses = uses + 1 where id = v_k.id;
  v_token := private.new_grant_token();
  -- 24 h, o menos si el drop abre antes o la llave caduca antes.
  v_expires := least(now() + interval '24 hours', coalesce(v_d.opens_at, 'infinity'), coalesce(v_k.expires_at, 'infinity'));
  insert into public.drop_key_grants (drop_id, key_id, token_hash, expires_at)
  values (p_drop, v_k.id, private.token_hash(v_token), v_expires);
  insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok) values (p_session, p_net, p_drop, true);
  perform private.log('drop_key_redeem', p_drop, jsonb_build_object('lote', v_b.name,
    'usos', jsonb_build_object('antes', v_k.uses, 'despues', v_k.uses + 1)), 'web');
  return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_expires);
end;
$$;

-- Hashes de los tokens que manda el navegador (como mucho 10, solo con forma de token).
create or replace function private.grant_hashes(p_tokens text[])
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(private.token_hash(t)), '{}')
  from (select t from unnest(coalesce(p_tokens, '{}')) t where t ~ '^[0-9a-f]{64}$' limit 10) x
$$;

-- Drops en fase «llave» con un permiso vigente entre estos tokens (para pintar el botón de compra).
create or replace function public.drop_key_grant_drops(p_tokens text[])
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct g.drop_id), '{}')
  from public.drop_key_grants g join public.drops d on d.id = g.drop_id
  where g.token_hash = any (private.grant_hashes(p_tokens)) and g.expires_at > now() and private.drop_key_phase(d)
$$;

-- Texto literal de la casilla (igual que waitlistConsentText en src/modules/drops/domain.ts)
-- y versión del aviso: es lo que se guarda como prueba del consentimiento.
create or replace function private.waitlist_wording(p_drop public.drops)
returns text language sql immutable set search_path = '' as $$
  select left('«Quiero que me aviséis por correo cuando abra ' || p_drop.name || '.» Casilla sin marcar de «Avísame» en /drops/'
    || p_drop.slug || ' (aviso v2026-12-17). Solo para avisar de este drop.', 500)
$$;

-- «Avísame», primer paso del doble opt-in. Email en minúsculas, consentimiento
-- explícito obligatorio, campo trampa (responde «ignored» y no guarda). Deja la
-- petición pendiente de confirmar 48 h con el SHA-256 del token del enlace
-- (p_token_hash; el token lo genera el servidor y va en el correo). No crea ficha
-- en el CRM ni prueba de consentimiento: eso pasa al confirmar.
-- p_net y p_email_hash: huellas HMAC (RATE_LIMIT_SECRET) de la red y del email
-- para el freno: 10 altas por hora por red y 5 en 24 h por email (nadie recibe
-- más de 5 correos de confirmación al día). Sin tope global.
-- Devuelve {status: 'pending', id} (hay que mandar el correo), {status: 'already'}
-- (ya estaba confirmado: no se manda nada) o {status: 'ignored'} (trampa).
-- Solo en las fases «anunciado» y «llave».
create or replace function public.waitlist_join(p_drop uuid, p_email text, p_consent boolean, p_hp text,
  p_net text, p_email_hash text, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_d public.drops;
  v_phase text;
  v_id uuid;
begin
  if btrim(coalesce(p_hp, '')) <> '' then
    return jsonb_build_object('status', 'ignored');
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if p_consent is not true then
    raise exception 'consent_required' using errcode = '22023';
  end if;
  if not private.is_hex64(p_net) or not private.is_hex64(p_email_hash) or not private.is_hex64(p_token_hash) then
    raise exception 'invalid_session' using errcode = '22023';
  end if;
  select * into v_d from public.drops where id = p_drop;
  v_phase := case when found then private.drop_phase(v_d, false) end;
  if v_phase is null or v_phase not in ('anunciado', 'llave') then
    raise exception 'waitlist_closed' using errcode = '22023';
  end if;
  -- Una a la vez por red y por email, para que el freno cuente bien (siempre en este orden).
  perform pg_advisory_xact_lock(hashtext('waitlist_join:n:' || p_net));
  perform pg_advisory_xact_lock(hashtext('waitlist_join:e:' || p_email_hash));
  delete from public.waitlist_pending where expires_at <= now();
  delete from public.waitlist_attempts where at < now() - interval '24 hours';
  if exists (select 1 from public.waitlist where drop_id = p_drop and lower(btrim(email)) = v_email and consent) then
    delete from public.waitlist_pending where drop_id = p_drop and email = v_email;
    return jsonb_build_object('status', 'already');
  end if;
  if (select count(*) from public.waitlist_attempts where net_hash = p_net and at > now() - interval '1 hour') >= 10
     or (select count(*) from public.waitlist_attempts where email_hash = p_email_hash and at > now() - interval '24 hours') >= 5 then
    raise exception 'rate_limited' using errcode = '22023';
  end if;
  insert into public.waitlist_attempts (net_hash, email_hash) values (p_net, p_email_hash);
  -- Volver a apuntarse renueva el enlace (el anterior deja de valer).
  insert into public.waitlist_pending (drop_id, email, token_hash, wording, expires_at)
  values (p_drop, v_email, p_token_hash, private.waitlist_wording(v_d), now() + interval '48 hours')
  on conflict (drop_id, email) do update set token_hash = excluded.token_hash, wording = excluded.wording,
    expires_at = excluded.expires_at, created_at = now()
  returning id into v_id;
  perform private.log('waitlist_join', p_drop, jsonb_build_object('drop', v_d.slug, 'pendiente', true), 'web');
  return jsonb_build_object('status', 'pending', 'id', v_id);
end;
$$;

-- Segundo paso: el enlace del correo (p_token_hash = SHA-256 del token). Vale una
-- vez y durante 48 h. Solo entonces entra en la lista (el trigger del CRM crea o
-- completa la ficha) y queda la prueba: origen «lista de espera», propósito
-- «avisarte de este drop», el texto literal de la casilla y la confirmación.
-- Devuelve {status: 'ok' | 'closed' | 'invalid', drop?, name?}.
create or replace function public.waitlist_confirm(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p public.waitlist_pending;
  v_d public.drops;
  v_w public.waitlist;
  v_customer uuid;
begin
  if not private.is_hex64(p_token_hash) then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_p from public.waitlist_pending where token_hash = p_token_hash and expires_at > now() for update;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  delete from public.waitlist_pending where id = v_p.id;
  select * into v_d from public.drops where id = v_p.drop_id;
  if private.drop_phase(v_d, false) not in ('anunciado', 'llave') then
    return jsonb_build_object('status', 'closed', 'drop', v_d.slug, 'name', v_d.name);
  end if;
  select * into v_w from public.waitlist where drop_id = v_p.drop_id and lower(btrim(email)) = v_p.email for update;
  if found and v_w.consent then
    return jsonb_build_object('status', 'ok', 'drop', v_d.slug, 'name', v_d.name);
  end if;
  if found then
    delete from public.waitlist where id = v_w.id;
  end if;
  insert into public.waitlist (id, email, drop_id, consent) values (v_p.id, v_p.email, v_p.drop_id, true);
  v_customer := (select id from public.customers where email = v_p.email and anonymized_at is null);
  if v_customer is not null then
    insert into public.customer_consents (customer_id, purpose, granted, source, wording, drop_id)
    values (v_customer, 'avisarte de este drop', true, 'lista de espera',
            left(v_p.wording || ' Confirmado con el enlace del correo de confirmación.', 500), v_p.drop_id);
  end if;
  perform private.log('waitlist_confirm', coalesce(v_customer, v_p.drop_id), jsonb_build_object('drop', v_d.slug), 'web');
  return jsonb_build_object('status', 'ok', 'drop', v_d.slug, 'name', v_d.name);
end;
$$;

-- Baja con el enlace firmado de cualquier correo de la lista de espera (el
-- servidor comprueba la firma y pasa el id). Pendiente: se borra y el enlace de
-- confirmar deja de valer. Confirmada: se quita de la lista y queda la retirada
-- en el historial del CRM. Siempre «ok» (también si no existe o ya se dio de baja).
create or replace function public.waitlist_withdraw(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_drop uuid;
  v_w public.waitlist;
  v_d public.drops;
  v_customer uuid;
begin
  if p_id is null then
    return 'ok';
  end if;
  delete from public.waitlist_pending where id = p_id returning drop_id into v_drop;
  if v_drop is not null then
    perform private.log('waitlist_withdraw', v_drop, jsonb_build_object('pendiente', true), 'web');
    return 'ok';
  end if;
  select * into v_w from public.waitlist where id = p_id for update;
  if not found then
    return 'ok';
  end if;
  delete from public.waitlist where id = p_id;
  select * into v_d from public.drops where id = v_w.drop_id;
  v_customer := (select id from public.customers where email = lower(btrim(v_w.email)) and anonymized_at is null);
  if v_customer is not null then
    insert into public.customer_consents (customer_id, purpose, granted, source, wording, drop_id)
    values (v_customer, 'avisarte de este drop', false, 'baja en el correo',
            left('Baja con el enlace del correo de la lista de espera de ' || v_d.name || '.', 500), v_w.drop_id);
  end if;
  perform private.log('waitlist_withdraw', coalesce(v_customer, v_w.drop_id),
    private.diff(jsonb_build_object('en_lista', true), jsonb_build_object('en_lista', false)) || jsonb_build_object('drop', v_d.slug), 'web');
  return 'ok';
end;
$$;

-- Panel: quitar a alguien de la lista de espera de un drop (lo pide por correo,
-- por teléfono…). Queda en el registro (sin el email) y como retirada en el CRM.
create or replace function public.admin_waitlist_remove(p_drop uuid, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_d public.drops;
  v_pending integer;
  v_listed integer;
  v_customer uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_d from public.drops where id = p_drop;
  if not found then
    raise exception 'unknown_drop' using errcode = '22023';
  end if;
  delete from public.waitlist_pending where drop_id = p_drop and email = v_email;
  get diagnostics v_pending = row_count;
  delete from public.waitlist where drop_id = p_drop and lower(btrim(email)) = v_email;
  get diagnostics v_listed = row_count;
  if v_pending + v_listed = 0 then
    raise exception 'not_in_waitlist' using errcode = '22023';
  end if;
  v_customer := (select id from public.customers where email = v_email and anonymized_at is null);
  if v_listed > 0 and v_customer is not null then
    insert into public.customer_consents (customer_id, purpose, granted, source, wording, author, drop_id)
    values (v_customer, 'avisarte de este drop', false, 'panel',
            left('Quitado de la lista de espera de ' || v_d.name || ' desde el panel.', 500), auth.uid(), p_drop);
  end if;
  perform private.log('waitlist_remove', coalesce(v_customer, p_drop),
    private.diff(jsonb_build_object('en_lista', true), jsonb_build_object('en_lista', false)) || jsonb_build_object('drop', v_d.slug));
end;
$$;

-- Purga (tarea programada, una vez al día; ver web/README.md): lo pendiente de
-- confirmar caducado (48 h), los intentos de más de 24 h, los permisos caducados
-- hace más de 24 h y las listas de espera de drops archivados hace más de 6 meses
-- (plazo propuesto, pendiente del OK del dueño; está en la política de privacidad).
create or replace function public.drops_purge()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pending integer;
  v_key_attempts integer;
  v_wait_attempts integer;
  v_grants integer;
  v_total integer := 0;
  v_n integer;
  v_d record;
begin
  delete from public.waitlist_pending where expires_at <= now();
  get diagnostics v_pending = row_count;
  delete from public.drop_key_attempts where at < now() - interval '24 hours';
  get diagnostics v_key_attempts = row_count;
  delete from public.waitlist_attempts where at < now() - interval '24 hours';
  get diagnostics v_wait_attempts = row_count;
  delete from public.drop_key_grants where expires_at < now() - interval '24 hours';
  get diagnostics v_grants = row_count;
  for v_d in select d.id, d.slug from public.drops d where d.archived_at < now() - interval '6 months' loop
    delete from public.waitlist where drop_id = v_d.id;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      v_total := v_total + v_n;
      perform private.log('waitlist_purge', v_d.id, jsonb_build_object('drop', v_d.slug, 'filas', v_n), 'trigger');
    end if;
  end loop;
  return jsonb_build_object('waitlist', v_total, 'pending', v_pending, 'key_attempts', v_key_attempts,
    'waitlist_attempts', v_wait_attempts, 'grants', v_grants);
end;
$$;

-- -----------------------------------------------------------------------------
-- Checkout: la misma función de 20261216130000_panel_market.sql con un solo
-- cambio. Una pieza de un drop en fase «llave» se puede comprar si llega un
-- permiso vigente para ESE drop (p_grants: tokens de la cookie, los lee el
-- servidor). Lo demás no cambia. Se borra y se vuelve a crear porque cambia la
-- firma (p_grants con valor por defecto: las llamadas de 4 argumentos siguen igual).
-- -----------------------------------------------------------------------------
drop function public.checkout_create(uuid, jsonb, jsonb, integer);
create function public.checkout_create(
  p_request_id uuid, p_items jsonb, p_contact jsonb, p_hold_minutes integer default 30, p_grants text[] default '{}'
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
  v_grants text[] := private.grant_hashes(p_grants);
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
    where v.id = (x ->> 'variant_id')::uuid and v.active and p.active and p.status = 'published'
      and (private.drop_open(d)
           -- Único cambio: fase «llave» con un permiso vigente de este drop.
           or (private.drop_key_phase(d) and exists (
                 select 1 from public.drop_key_grants g
                 where g.drop_id = d.id and g.expires_at > now() and g.token_hash = any (v_grants))))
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
-- Permisos y RLS: nada se lee ni se escribe directamente; solo por funciones.
-- -----------------------------------------------------------------------------
alter table public.drop_key_batches enable row level security;
alter table public.drop_key_grants enable row level security;
alter table public.drop_key_attempts enable row level security;
alter table public.drop_notices enable row level security;
alter table public.waitlist_pending enable row level security;
alter table public.waitlist_attempts enable row level security;
revoke all on public.drop_key_batches, public.drop_key_grants, public.drop_key_attempts, public.drop_notices,
  public.drop_keys, public.waitlist, public.waitlist_pending, public.waitlist_attempts from anon, authenticated;

revoke all on function public.admin_drops(), public.admin_drop(text), public.admin_drop_save(uuid, jsonb), public.admin_drop_archive(uuid),
  public.admin_drop_keys_generate(uuid, jsonb), public.admin_drop_key_batch_revoke(uuid),
  public.admin_drop_notice_save(uuid, text, timestamptz), public.admin_waitlist_export(uuid), public.admin_home_sales(),
  public.admin_waitlist_remove(uuid, text)
  from public, anon;
-- Las admin_* las llama el usuario con su sesión: cada una comprueba rol y aal2.
grant execute on function public.admin_drops(), public.admin_drop(text), public.admin_drop_save(uuid, jsonb), public.admin_drop_archive(uuid),
  public.admin_drop_keys_generate(uuid, jsonb), public.admin_drop_key_batch_revoke(uuid),
  public.admin_drop_notice_save(uuid, text, timestamptz), public.admin_waitlist_export(uuid), public.admin_home_sales(),
  public.admin_waitlist_remove(uuid, text)
  to authenticated;

-- Tienda pública: solo el servidor con la clave de servicio.
revoke all on function public.drop_key_redeem(uuid, text, text, text), public.drop_key_grant_drops(text[]),
  public.waitlist_join(uuid, text, boolean, text, text, text, text), public.waitlist_confirm(text), public.waitlist_withdraw(uuid),
  public.drops_purge(), public.checkout_create(uuid, jsonb, jsonb, integer, text[])
  from public, anon, authenticated;
grant execute on function public.drop_key_redeem(uuid, text, text, text), public.drop_key_grant_drops(text[]),
  public.waitlist_join(uuid, text, boolean, text, text, text, text), public.waitlist_confirm(text), public.waitlist_withdraw(uuid),
  public.drops_purge(), public.checkout_create(uuid, jsonb, jsonb, integer, text[])
  to service_role;

revoke all on function private.drop_sold_out(uuid), private.drop_phase(public.drops, boolean), private.drop_key_phase(public.drops),
  private.drop_dates_error(boolean, timestamptz, timestamptz, timestamptz, timestamptz), private.token_hash(text), private.is_hex64(text),
  private.new_grant_token(), private.drop_facts(public.drops), private.drop_audit_view(uuid), private.grant_hashes(text[]),
  private.waitlist_wording(public.drops)
  from public, anon, authenticated;
