-- =============================================================================
-- SOAPBRXND · panel interno y CRM (fase 2, primer bloque)
-- Un cliente = un email. La ficha une compras (orders), encargos custom y
-- lista de espera. El equipo entra con email + código de app (MFA, aal2) y
-- toda escritura pasa por funciones admin_* que comprueban el rol.
-- Diseño: canvas «SOAPBRXND · Back-office y CRM» (cierre 15/12/2026).
-- =============================================================================

-- Ninguna función nueva de private nace ejecutable por PUBLIC (anon y
-- authenticated tienen USAGE en el esquema por las políticas de la tienda).
alter default privileges in schema private revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- Equipo y roles
-- -----------------------------------------------------------------------------
create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role text not null check (role in ('dueno', 'tienda', 'taller')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Rol del usuario actual, solo si está activo y entró con el segundo factor.
create or replace function private.staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select s.role from public.staff s
  where s.user_id = auth.uid() and s.active
    and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

-- Corta con 42501 si el usuario no tiene uno de los roles pedidos.
create or replace function private.require_role(p_roles text[])
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text := private.staff_role();
begin
  if v_role is null or not (v_role = any (p_roles)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

-- Registro de quién cambió qué: las funciones admin_* (origen «panel», con
-- usuario), el formulario público (origen «web») y los triggers (origen
-- «trigger»; usuario nulo salvo que el cambio venga de una sesión).
create table private.audit (
  id bigint generated always as identity primary key,
  user_id uuid,
  origin text not null default 'panel' check (origin in ('panel', 'web', 'trigger')),
  action text not null,
  target uuid,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

create or replace function private.log(p_action text, p_target uuid, p_detail jsonb default '{}'::jsonb, p_origin text default 'panel')
returns void language sql security definer set search_path = '' as $$
  insert into private.audit (user_id, origin, action, target, detail)
  values (auth.uid(), p_origin, p_action, p_target, coalesce(p_detail, '{}'::jsonb))
$$;

-- Qué cambió, campo a campo: {campo: {antes, despues}}. Un valor de más de
-- 80 caracteres (briefing, notas…) no se copia: queda {cambiado: true}.
create or replace function private.diff(p_old jsonb, p_new jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, case
      when char_length(coalesce(p_old ->> k, '')) > 80 or char_length(coalesce(p_new ->> k, '')) > 80
        then jsonb_build_object('cambiado', true)
      else jsonb_build_object('antes', coalesce(p_old -> k, 'null'::jsonb), 'despues', coalesce(p_new -> k, 'null'::jsonb)) end), '{}'::jsonb)
  from (select jsonb_object_keys(coalesce(p_old, '{}'::jsonb) || coalesce(p_new, '{}'::jsonb)) as k) keys
  where (p_old -> k) is distinct from (p_new -> k)
$$;

-- Para la supresión: deja los nombres de los campos y quita los valores.
create or replace function private.redact(p_detail jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, case
      when jsonb_typeof(value) = 'object' and (value ? 'antes' or value ? 'despues') then jsonb_build_object('cambiado', true)
      else value end), '{}'::jsonb)
  from jsonb_each(coalesce(p_detail, '{}'::jsonb))
$$;

-- Altas, cambios de rol o de activo y bajas del equipo (hoy solo por SQL).
create or replace function private.staff_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then jsonb_build_object('role', old.role, 'active', old.active, 'name', old.name) end;
  v_new jsonb := case when tg_op <> 'DELETE' then jsonb_build_object('role', new.role, 'active', new.active, 'name', new.name) end;
  v_diff jsonb := private.diff(v_old, v_new);
begin
  if v_diff <> '{}'::jsonb then
    perform private.log('staff_' || lower(tg_op), coalesce(new.user_id, old.user_id), v_diff, 'trigger');
  end if;
  return null;
end;
$$;
create trigger staff_audit after insert or update or delete on public.staff
  for each row execute function private.staff_audit();

-- -----------------------------------------------------------------------------
-- Clientes
-- -----------------------------------------------------------------------------
-- Preferencias de un cliente: objeto plano de textos, como mucho 20 claves de
-- 40 caracteres y valores de 200 (los mismos límites que readPreferences en TS).
create or replace function private.valid_preferences(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
    and (select count(*) from jsonb_object_keys(p)) <= 20
    and not exists (select 1 from jsonb_each(p) e
                    where jsonb_typeof(e.value) <> 'string' or char_length(e.key) not between 1 and 40
                       or char_length(e.value #>> '{}') not between 1 and 200)
$$;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  name text not null default '' check (char_length(name) <= 120),
  phone text check (char_length(phone) <= 30),
  city text check (char_length(city) <= 120),
  kind text not null default 'particular' check (kind in ('particular', 'artista', 'empresa')),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  preferences jsonb not null default '{}'::jsonb check (private.valid_preferences(preferences)),
  marketing_consent boolean not null default false,
  consent_at timestamptz,
  source text check (char_length(source) <= 80),
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  author uuid,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index customer_notes_customer_idx on public.customer_notes (customer_id, created_at desc);

-- Historial de consentimientos (prueba: qué, cuándo, de dónde y con qué
-- texto). customers.marketing_consent es solo el estado actual.
create table public.customer_consents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  purpose text not null default 'comunicaciones' check (purpose in ('comunicaciones')),
  granted boolean not null,
  source text not null check (char_length(source) between 1 and 80),
  wording text not null check (char_length(wording) between 1 and 500),
  author uuid,
  at timestamptz not null default now()
);
create index customer_consents_idx on public.customer_consents (customer_id, at desc);

-- Lista de espera: «avísame de este drop» (consent) no es aceptar correos en
-- general. Solo una casilla aparte y explícita (marketing_consent) activa el
-- consentimiento de comunicaciones en la ficha.
alter table public.waitlist add column marketing_consent boolean not null default false;

-- Crea o completa la ficha de un email. Nunca pisa lo que ya hay: solo rellena
-- lo vacío. No toca el consentimiento (ver private.set_consent).
create or replace function private.touch_customer(
  p_email text, p_name text default null, p_phone text default null, p_city text default null,
  p_source text default null, p_origin text default 'panel'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := left(coalesce(btrim(p_name), ''), 120);
  v_phone text := left(nullif(btrim(p_phone), ''), 30);
  v_city text := left(nullif(btrim(p_city), ''), 120);
  v_c public.customers;
  v_filled text[] := '{}';
begin
  -- Las fichas borradas llevan un email fantasma: nadie puede volver a colgarse de ellas.
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254
     or v_email like '%@anonimo.invalid' then
    return null;
  end if;
  insert into public.customers (email, name, phone, city, source)
  values (v_email, v_name, v_phone, v_city, left(p_source, 80))
  on conflict (email) do nothing
  returning * into v_c;
  if v_c.id is not null then
    perform private.log('customer_create', v_c.id, jsonb_build_object('source', left(p_source, 80)), p_origin);
    return v_c.id;
  end if;

  select * into v_c from public.customers where email = v_email for update;
  if v_c.name = '' and v_name <> '' then v_filled := array_append(v_filled, 'name'); end if;
  if v_c.phone is null and v_phone is not null then v_filled := array_append(v_filled, 'phone'); end if;
  if v_c.city is null and v_city is not null then v_filled := array_append(v_filled, 'city'); end if;
  update public.customers set
    name = case when name = '' then v_name else name end,
    phone = coalesce(phone, v_phone),
    city = coalesce(city, v_city),
    updated_at = now()
  where id = v_c.id;
  perform private.log('customer_touch', v_c.id,
    jsonb_build_object('source', left(p_source, 80), 'completa', to_jsonb(v_filled)), p_origin);
  return v_c.id;
end;
$$;

-- Cambia el consentimiento de comunicaciones y deja la prueba. Sin cambio, no hace nada.
create or replace function private.set_consent(p_customer uuid, p_granted boolean, p_source text, p_wording text, p_origin text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_now boolean;
begin
  select marketing_consent into v_now from public.customers where id = p_customer for update;
  if v_now is null or v_now = p_granted then
    return;
  end if;
  insert into public.customer_consents (customer_id, granted, source, wording, author)
  values (p_customer, p_granted, left(p_source, 80), left(p_wording, 500), auth.uid());
  update public.customers set marketing_consent = p_granted, consent_at = now(), updated_at = now() where id = p_customer;
  perform private.log(case when p_granted then 'consent_grant' else 'consent_withdraw' end, p_customer,
    jsonb_build_object('source', left(p_source, 80)), p_origin);
end;
$$;

-- Ninguna escritura sobre una ficha borrada (ni notas, ni encargos, ni ediciones).
create or replace function private.assert_customer_live(p_customer uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.customers where id = p_customer and anonymized_at is null) then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;
end;
$$;

-- Pedidos y lista de espera se cruzan con la ficha por email, siempre en minúsculas.
create index orders_email_lower_idx on public.orders (lower(btrim(email)));
create index waitlist_email_lower_idx on public.waitlist (lower(btrim(email)));

-- Cada pedido pagado y cada alta en lista de espera aparece en el CRM sin
-- hacer nada. Un pedido abandonado antes de pagar no crea ficha.
create or replace function private.customers_from_order()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('paid', 'needs_attention', 'shipped', 'delivered')
     and (tg_op = 'INSERT' or old.status not in ('paid', 'needs_attention', 'shipped', 'delivered')) then
    perform private.touch_customer(new.email, new.full_name, new.phone, new.address ->> 'city', 'tienda', 'trigger');
  end if;
  return new;
end;
$$;
create trigger orders_touch_customer after insert or update of status on public.orders
  for each row execute function private.customers_from_order();

create or replace function private.customers_from_waitlist()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := private.touch_customer(new.email, null, null, null, 'lista de espera', 'trigger');
begin
  if v_id is not null and new.marketing_consent then
    perform private.set_consent(v_id, true, 'lista de espera',
      'Casilla aparte y explícita al apuntarse a la lista de espera: acepta recibir comunicaciones de SOAPBRXND.', 'trigger');
  end if;
  return new;
end;
$$;
create trigger waitlist_touch_customer after insert on public.waitlist
  for each row execute function private.customers_from_waitlist();

-- Lo que ya existe antes del panel (la casilla de comunicaciones es nueva: nadie la tiene).
select private.touch_customer(o.email, o.full_name, o.phone, o.address ->> 'city', 'tienda', 'trigger')
from public.orders o where o.status in ('paid', 'needs_attention', 'shipped', 'delivered') order by o.created_at;
select private.touch_customer(w.email, null, null, null, 'lista de espera', 'trigger')
from public.waitlist w order by w.created_at;

-- -----------------------------------------------------------------------------
-- Customs: del «¿me hacéis algo?» a la factura cobrada
-- -----------------------------------------------------------------------------
-- Tipos de encargo: lista cerrada, la misma que TIPOS_CUSTOM en src/modules/customs/form.ts.
create or replace function private.custom_types()
returns text[] language sql immutable set search_path = '' as $$
  select array['Prenda a medida', 'Pieza para un evento', 'Arreglo de una pieza mía', 'Diseño gráfico',
               'Newsletter / contraseña de drops', 'Otra cosa']
$$;

create table public.customs (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity unique,
  customer_id uuid not null references public.customers (id),
  origin text not null default 'panel' check (origin in ('panel', 'web')),
  title text not null check (char_length(title) between 1 and 160),
  request_type text check (request_type = any (private.custom_types())),
  stage text not null default 'solicitud'
    check (stage in ('solicitud', 'briefing', 'presupuesto', 'senal', 'produccion', 'entregado', 'cobrado', 'perdido')),
  event_label text check (char_length(event_label) <= 120),
  event_date date,
  due_date date,
  brief text not null default '' check (char_length(brief) <= 8000),
  budget_hint text check (char_length(budget_hint) <= 60),
  confidential_until date,
  quote_cents integer check (quote_cents >= 0),
  deposit_cents integer check (deposit_cents >= 0),
  deposit_paid_at timestamptz,
  delivered_at timestamptz,
  paid_at timestamptz,
  lost_reason text check (char_length(lost_reason) <= 300),
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customs_customer_idx on public.customs (customer_id);
create index customs_stage_idx on public.customs (stage);
create index customs_origin_idx on public.customs (origin, created_at);

create table public.custom_quote_lines (
  id uuid primary key default gen_random_uuid(),
  custom_id uuid not null references public.customs (id) on delete cascade,
  concept text not null check (char_length(concept) between 1 and 160),
  cents integer not null check (cents between -10000000 and 10000000),
  position integer not null default 0
);
create index custom_quote_lines_idx on public.custom_quote_lines (custom_id, position);

-- Piezas del encargo: lo que el taller ficha y lo que cuesta en material.
create table public.custom_items (
  id uuid primary key default gen_random_uuid(),
  custom_id uuid not null references public.customs (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'cola' check (status in ('cola', 'corte', 'confeccion', 'estampado', 'terminada')),
  hours_planned numeric(6, 2) not null default 0 check (hours_planned >= 0),
  hours_real numeric(6, 2) not null default 0 check (hours_real >= 0),
  material_cents integer not null default 0 check (material_cents >= 0),
  position integer not null default 0
);
create index custom_items_idx on public.custom_items (custom_id, position);

-- Conversación e historial del encargo.
create table public.custom_events (
  id uuid primary key default gen_random_uuid(),
  custom_id uuid not null references public.customs (id) on delete cascade,
  kind text not null check (kind in ('nota', 'correo', 'fase', 'pago', 'web')),
  body text not null check (char_length(body) between 1 and 8000),
  author uuid,
  created_at timestamptz not null default now()
);
create index custom_events_idx on public.custom_events (custom_id, created_at desc);

-- Ajustes del negocio que alimentan los márgenes (tarifa de taller, etc.).
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.settings (key, value) values ('workshop_rate_cents', '1200'::jsonb);

create or replace function private.workshop_rate()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.settings where key = 'workshop_rate_cents'), 1200)
$$;

-- -----------------------------------------------------------------------------
-- Lecturas del panel
-- -----------------------------------------------------------------------------
-- Quién soy (también sin segundo factor, para que el acceso sepa qué paso toca).
create or replace function public.admin_whoami()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', s.name, 'role', s.role, 'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'))
  from public.staff s where s.user_id = auth.uid() and s.active
$$;

-- Hechos por cliente; los segmentos (repite, VIP, dormido…) se calculan en
-- src/modules/crm/domain.ts para que la regla viva en un solo sitio.
create or replace function private.customer_facts(p_customer public.customers)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_customer.id, 'email', p_customer.email, 'name', p_customer.name, 'phone', p_customer.phone,
    'city', p_customer.city, 'kind', p_customer.kind, 'tags', to_jsonb(p_customer.tags),
    'marketing_consent', p_customer.marketing_consent, 'consent_at', p_customer.consent_at,
    'source', p_customer.source, 'created_at', p_customer.created_at, 'anonymized', p_customer.anonymized_at is not null,
    'orders_count', (select count(*) from public.orders o
                     where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'shipped', 'delivered')),
    'spent_cents', (select coalesce(sum(o.total_cents), 0) from public.orders o
                    where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'shipped', 'delivered'))
                 + (select coalesce(sum(c.quote_cents), 0) from public.customs c
                    where c.customer_id = p_customer.id and c.stage = 'cobrado'),
    'last_order_at', (select max(o.created_at) from public.orders o
                      where lower(btrim(o.email)) = p_customer.email and o.status in ('paid', 'shipped', 'delivered')),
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

-- La búsqueda y los segmentos se hacen en src/modules/crm/domain.ts (un solo sitio).
create or replace function public.admin_crm_customers()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return coalesce((select jsonb_agg(private.customer_facts(c) order by c.updated_at desc) from public.customers c), '[]'::jsonb);
end;
$$;

create or replace function public.admin_crm_customer(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_c public.customers;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customers where id = p_id;
  if not found then
    return null;
  end if;
  return private.customer_facts(v_c) || jsonb_build_object(
    'preferences', v_c.preferences,
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'status', o.status, 'total_cents', o.total_cents, 'created_at', o.created_at,
        'lines', (select coalesce(string_agg(l.product_name || case when l.variant_label <> '' then ' · ' || l.variant_label else '' end, ', '), '')
                  from public.order_lines l where l.order_id = o.id)
      ) order by o.created_at desc)
      from public.orders o where lower(btrim(o.email)) = v_c.email and o.status <> 'pending'), '[]'::jsonb),
    'customs', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'stage', c.stage,
                                          'quote_cents', c.quote_cents, 'created_at', c.created_at, 'updated_at', c.updated_at)
                       order by c.created_at desc)
      from public.customs c where c.customer_id = v_c.id), '[]'::jsonb),
    'waitlist', coalesce((
      select jsonb_agg(jsonb_build_object('drop', d.name, 'created_at', w.created_at, 'consent', w.consent) order by w.created_at desc)
      from public.waitlist w join public.drops d on d.id = w.drop_id where lower(btrim(w.email)) = v_c.email), '[]'::jsonb),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('granted', k.granted, 'source', k.source, 'wording', k.wording, 'at', k.at)
                       order by k.at desc, k.id)
      from public.customer_consents k where k.customer_id = v_c.id), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at,
                                          'author', (select s.name from public.staff s where s.user_id = n.author))
                       order by n.created_at desc)
      from public.customer_notes n where n.customer_id = v_c.id), '[]'::jsonb)
  );
end;
$$;

create or replace function private.custom_summary(p_custom public.customs)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_custom.id, 'number', p_custom.number, 'title', p_custom.title, 'stage', p_custom.stage,
    'request_type', p_custom.request_type, 'event_label', p_custom.event_label, 'event_date', p_custom.event_date,
    'due_date', p_custom.due_date, 'quote_cents', p_custom.quote_cents, 'deposit_cents', p_custom.deposit_cents,
    'deposit_paid_at', p_custom.deposit_paid_at, 'delivered_at', p_custom.delivered_at, 'paid_at', p_custom.paid_at,
    'lost_reason', p_custom.lost_reason, 'confidential_until', p_custom.confidential_until,
    'budget_hint', p_custom.budget_hint, 'stage_changed_at', p_custom.stage_changed_at,
    'created_at', p_custom.created_at, 'updated_at', p_custom.updated_at,
    'customer', (select jsonb_build_object('id', c.id, 'name', c.name, 'email', c.email, 'kind', c.kind, 'tags', to_jsonb(c.tags),
                                           'anonymized', c.anonymized_at is not null)
                 from public.customers c where c.id = p_custom.customer_id),
    'items_total', (select count(*) from public.custom_items i where i.custom_id = p_custom.id),
    'items_done', (select count(*) from public.custom_items i where i.custom_id = p_custom.id and i.status = 'terminada')
  )
$$;

create or replace function public.admin_crm_customs()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return coalesce((select jsonb_agg(private.custom_summary(c) order by c.stage_changed_at desc) from public.customs c), '[]'::jsonb);
end;
$$;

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
                                          'material_cents', i.material_cents) order by i.position)
                       from public.custom_items i where i.custom_id = v_c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'body', e.body, 'created_at', e.created_at,
                                           'author', (select s.name from public.staff s where s.user_id = e.author))
                                         order by e.created_at desc)
                        from public.custom_events e where e.custom_id = v_c.id), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Escrituras del panel
-- -----------------------------------------------------------------------------
-- Alta (p_id nulo) o edición. El alta con un email que ya existe solo
-- completa lo vacío y suma etiquetas: nunca pisa un dato ya puesto.
create or replace function public.admin_crm_customer_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_kind text := coalesce(p_data ->> 'kind', 'particular');
  v_tags text[];
  v_before jsonb;
  v_after jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if jsonb_typeof(p_data) is distinct from 'object' or v_kind not in ('particular', 'artista', 'empresa') then
    raise exception 'invalid_customer' using errcode = '22023';
  end if;
  if p_data ? 'preferences' and not private.valid_preferences(p_data -> 'preferences') then
    raise exception 'invalid_preferences' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct left(btrim(t), 40)) filter (where btrim(t) <> ''), '{}')
  into v_tags from jsonb_array_elements_text(coalesce(p_data -> 'tags', '[]'::jsonb)) t;

  if v_id is null then
    v_id := private.touch_customer(p_data ->> 'email', null, null, null, 'panel', 'panel');
    if v_id is null then
      raise exception 'invalid_email' using errcode = '22023';
    end if;
  end if;
  select jsonb_build_object('name', c.name, 'phone', c.phone, 'city', c.city, 'kind', c.kind, 'tags', to_jsonb(c.tags), 'preferences', c.preferences)
  into v_before from public.customers c where c.id = v_id;

  if p_id is null then
    update public.customers c set
      name = case when c.name = '' then left(coalesce(btrim(p_data ->> 'name'), ''), 120) else c.name end,
      phone = coalesce(c.phone, left(nullif(btrim(p_data ->> 'phone'), ''), 30)),
      city = coalesce(c.city, left(nullif(btrim(p_data ->> 'city'), ''), 120)),
      kind = case when c.kind = 'particular' then v_kind else c.kind end,
      tags = (array(select t from unnest(c.tags) t
                    union all
                    select t from unnest(v_tags) t where lower(t) not in (select lower(x) from unnest(c.tags) x)))[1:20],
      -- Preferencias: se suman las claves nuevas; las que ya había se quedan como estaban.
      preferences = case when p_data ? 'preferences' and private.valid_preferences((p_data -> 'preferences') || c.preferences)
                         then (p_data -> 'preferences') || c.preferences else c.preferences end,
      updated_at = now()
    where c.id = v_id and c.anonymized_at is null;
  else
    update public.customers set
      name = left(coalesce(btrim(p_data ->> 'name'), name), 120),
      phone = case when p_data ? 'phone' then left(nullif(btrim(p_data ->> 'phone'), ''), 30) else phone end,
      city = case when p_data ? 'city' then left(nullif(btrim(p_data ->> 'city'), ''), 120) else city end,
      kind = v_kind,
      tags = case when p_data ? 'tags' then v_tags else tags end,
      preferences = case when p_data ? 'preferences' then p_data -> 'preferences' else preferences end,
      updated_at = now()
    where id = v_id and anonymized_at is null;
  end if;
  if not found then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;
  select jsonb_build_object('name', c.name, 'phone', c.phone, 'city', c.city, 'kind', c.kind, 'tags', to_jsonb(c.tags), 'preferences', c.preferences)
  into v_after from public.customers c where c.id = v_id;
  perform private.log('customer_save', v_id, private.diff(v_before, v_after));
  return v_id;
end;
$$;

create or replace function public.admin_crm_customer_note(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  perform private.assert_customer_live(p_id);
  insert into public.customer_notes (customer_id, author, body) values (p_id, auth.uid(), btrim(p_body));
  update public.customers set updated_at = now() where id = p_id;
  perform private.log('customer_note', p_id, jsonb_build_object('caracteres', char_length(btrim(p_body))));
end;
$$;

-- Retirar el consentimiento de correos a petición del cliente. Darlo, solo
-- lo da el cliente (lista de espera con casilla explícita); el panel no.
create or replace function public.admin_crm_customer_consent_withdraw(p_id uuid, p_via text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_via is null or p_via not in ('correo', 'teléfono', 'en persona', 'otro') then
    raise exception 'invalid_consent' using errcode = '22023';
  end if;
  perform private.assert_customer_live(p_id);
  perform private.set_consent(p_id, false, 'panel · ' || p_via, 'Lo retira a petición del cliente (' || p_via || ').', 'panel');
end;
$$;

-- Derecho de supresión: se borran o neutralizan los datos personales de la
-- ficha, sus pedidos, su lista de espera, sus notas y sus customs (títulos,
-- briefing, conversación, conceptos del presupuesto y nombres de piezas, que
-- pueden llevar texto libre del cliente). Se conservan los importes (facturas)
-- y las fechas. Solo el dueño.
create or replace function public.admin_crm_customer_forget(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customers;
  v_ghost text;
  v_customs uuid[];
begin
  perform private.require_role(array['dueno']);
  select * into v_c from public.customers where id = p_id for update;
  if not found or v_c.anonymized_at is not null then
    raise exception 'unknown_customer' using errcode = '22023';
  end if;
  v_ghost := 'borrado-' || replace(v_c.id::text, '-', '') || '@anonimo.invalid';
  v_customs := array(select id from public.customs where customer_id = v_c.id);
  perform private.set_consent(v_c.id, false, 'supresión', 'Retirado al borrar sus datos personales.', 'panel');

  update public.orders set email = v_ghost, full_name = 'Cliente borrado', phone = null,
    address = jsonb_build_object('postal_code', address ->> 'postal_code', 'country', address ->> 'country'),
    updated_at = now()
  where lower(btrim(email)) = v_c.email;
  delete from public.waitlist where lower(btrim(email)) = v_c.email;
  delete from public.customer_notes where customer_id = v_c.id;

  update public.customs set
    title = 'Custom CU-' || lpad(number::text, 3, '0'), brief = '', event_label = null, budget_hint = null,
    lost_reason = case when lost_reason is null then null else 'Datos borrados' end, updated_at = now()
  where id = any (v_customs);
  update public.custom_events set body = case
      when kind = 'fase' then 'Pasa a «perdido»'
      else 'Contenido borrado (derecho de supresión).' end
  where custom_id = any (v_customs) and (kind <> 'fase' or body like 'Pasa a «perdido»:%');
  update public.custom_quote_lines set concept = 'Línea ' || position where custom_id = any (v_customs);
  update public.custom_items set name = 'Pieza ' || position where custom_id = any (v_customs);

  update public.customers set email = v_ghost, name = 'Cliente borrado', phone = null, city = null, tags = '{}',
    preferences = '{}'::jsonb, marketing_consent = false, consent_at = null, anonymized_at = now(), updated_at = now()
  where id = v_c.id;
  -- El registro guarda qué campos cambiaron, pero ya no sus valores.
  update private.audit set detail = private.redact(detail) where target = v_c.id or target = any (v_customs);
  perform private.log('customer_forget', v_c.id, jsonb_build_object('customs', cardinality(v_customs)));
end;
$$;

create or replace function public.admin_crm_custom_create(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_id uuid;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if jsonb_typeof(p_data) is distinct from 'object' or char_length(btrim(coalesce(p_data ->> 'title', ''))) not between 1 and 160 then
    raise exception 'invalid_custom' using errcode = '22023';
  end if;
  v_customer := coalesce((p_data ->> 'customer_id')::uuid,
                         private.touch_customer(p_data ->> 'email', p_data ->> 'name', null, null, 'custom', 'panel'));
  if v_customer is null then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  perform private.assert_customer_live(v_customer);
  insert into public.customs (customer_id, title, request_type, event_label, event_date, due_date, brief)
  values (v_customer, btrim(p_data ->> 'title'), nullif(btrim(coalesce(p_data ->> 'request_type', '')), ''), left(p_data ->> 'event_label', 120),
          nullif(p_data ->> 'event_date', '')::date, nullif(p_data ->> 'due_date', '')::date, left(coalesce(p_data ->> 'brief', ''), 8000))
  returning id into v_id;
  insert into public.custom_events (custom_id, kind, body, author) values (v_id, 'fase', 'Encargo abierto desde el panel.', auth.uid());
  perform private.log('custom_create', v_id, jsonb_build_object('customer', v_customer));
  return v_id;
end;
$$;

-- Mover de fase (el tablero arrastra; aquí se validan las reglas).
-- Mismas reglas que canMove() en src/modules/crm/domain.ts.
create or replace function public.admin_crm_custom_move(p_id uuid, p_stage text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customs;
  v_order text[] := array['solicitud', 'briefing', 'presupuesto', 'senal', 'produccion', 'entregado', 'cobrado'];
  v_from text;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customs where id = p_id for update;
  if not found then
    raise exception 'unknown_custom' using errcode = '22023';
  end if;
  if p_stage = v_c.stage then
    return private.custom_summary(v_c);
  end if;
  v_from := v_c.stage;
  if v_c.stage = 'cobrado' then
    raise exception 'custom_closed' using errcode = '22023';
  end if;
  -- Con la ficha borrada solo se cierra la cuenta (cobrado o perdido), sin texto nuevo.
  if not exists (select 1 from public.customers where id = v_c.customer_id and anonymized_at is null) then
    if p_stage not in ('cobrado', 'perdido') then
      raise exception 'unknown_customer' using errcode = '22023';
    end if;
    p_reason := 'Datos borrados';
  end if;
  if p_stage = 'perdido' then
    if char_length(btrim(coalesce(p_reason, ''))) = 0 then
      raise exception 'reason_required' using errcode = '22023';
    end if;
  elsif not (p_stage = any (v_order)) then
    raise exception 'invalid_stage' using errcode = '22023';
  elsif v_c.stage = 'perdido' and p_stage <> 'solicitud' then
    raise exception 'reopen_to_solicitud' using errcode = '22023';
  elsif array_position(v_order, p_stage) >= array_position(v_order, 'senal') and v_c.quote_cents is null then
    raise exception 'quote_required' using errcode = '22023';
  end if;

  update public.customs set
    stage = p_stage,
    lost_reason = case when p_stage = 'perdido' then left(btrim(p_reason), 300) else null end,
    deposit_paid_at = case when p_stage = 'senal' and deposit_paid_at is null then now() else deposit_paid_at end,
    delivered_at = case when p_stage = 'entregado' and delivered_at is null then now() else delivered_at end,
    paid_at = case when p_stage = 'cobrado' then now() else paid_at end,
    stage_changed_at = now(), updated_at = now()
  where id = p_id
  returning * into v_c;
  insert into public.custom_events (custom_id, kind, body, author)
  values (p_id, 'fase', 'Pasa a «' || p_stage || '»' || case when p_stage = 'perdido' then ': ' || btrim(p_reason) else '' end, auth.uid());
  perform private.log('custom_move', p_id, jsonb_build_object('stage', jsonb_build_object('antes', v_from, 'despues', p_stage)));
  return private.custom_summary(v_c);
end;
$$;

create or replace function public.admin_crm_custom_note(p_id uuid, p_body text, p_kind text default 'nota')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  if not exists (select 1 from public.customs where id = p_id) then
    raise exception 'unknown_custom' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 8000 or p_kind not in ('nota', 'correo', 'pago') then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  perform private.assert_customer_live((select customer_id from public.customs where id = p_id));
  insert into public.custom_events (custom_id, kind, body, author) values (p_id, p_kind, btrim(p_body), auth.uid());
  update public.customs set updated_at = now() where id = p_id;
  perform private.log('custom_note', p_id, jsonb_build_object('tipo', p_kind, 'caracteres', char_length(btrim(p_body))));
end;
$$;

-- Datos del encargo, presupuesto (líneas → total) y piezas, de una vez.
create or replace function private.custom_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', c.title, 'brief', c.brief, 'event_label', c.event_label, 'event_date', c.event_date,
    'due_date', c.due_date, 'confidential_until', c.confidential_until, 'deposit_cents', c.deposit_cents,
    'quote_cents', c.quote_cents,
    'lineas', (select count(*) from public.custom_quote_lines q where q.custom_id = c.id),
    'piezas', (select count(*) from public.custom_items i where i.custom_id = c.id),
    'horas_reales', (select coalesce(sum(i.hours_real), 0) from public.custom_items i where i.custom_id = c.id),
    'material_cents', (select coalesce(sum(i.material_cents), 0) from public.custom_items i where i.custom_id = c.id))
  from public.customs c where c.id = p_id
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
      update public.custom_items set
        name = btrim(v_item ->> 'name'), status = coalesce(v_item ->> 'status', 'cola'),
        hours_planned = coalesce((v_item ->> 'hours_planned')::numeric, 0), hours_real = coalesce((v_item ->> 'hours_real')::numeric, 0),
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

-- Formulario público /customs → solicitud en el tablero. Solo el servidor.
-- Valida tipos y tamaños otra vez, frena el abuso (3 por email en 24 h y 20 en
-- total por hora: si se pasa, no se guarda nada) y nunca pisa datos de una
-- ficha que ya existe (touch_customer solo rellena lo vacío).
create or replace function public.customs_request_submit(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_id uuid;
  v_email text := lower(btrim(coalesce(p_data ->> 'email', '')));
  v_name text := btrim(coalesce(p_data ->> 'nombre', ''));
  v_text text := btrim(coalesce(p_data ->> 'texto', ''));
  v_type text := nullif(btrim(coalesce(p_data ->> 'tipo', '')), '');
  v_budget text := nullif(btrim(coalesce(p_data ->> 'presupuesto', '')), '');
begin
  if jsonb_typeof(p_data) is distinct from 'object' or char_length(v_text) not between 10 and 4000
     or char_length(v_name) > 120 or char_length(v_budget) > 60
     or (v_type is not null and not (v_type = any (private.custom_types()))) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  -- Un envío a la vez, para que el freno cuente bien.
  perform pg_advisory_xact_lock(hashtext('customs_request_submit'));
  if (select count(*) from public.customs c join public.customers k on k.id = c.customer_id
      where c.origin = 'web' and k.email = v_email and c.created_at > now() - interval '24 hours') >= 3
     or (select count(*) from public.customs c where c.origin = 'web' and c.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited' using errcode = '22023';
  end if;
  v_customer := private.touch_customer(v_email, v_name, null, null, 'formulario customs', 'web');
  if v_customer is null then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  insert into public.customs (customer_id, origin, title, request_type, brief, budget_hint)
  values (v_customer, 'web', left(coalesce(v_type, 'Solicitud') || ' · ' || regexp_replace(v_text, '\s+', ' ', 'g'), 160),
          v_type, v_text, v_budget)
  returning id into v_id;
  insert into public.custom_events (custom_id, kind, body) values (v_id, 'web', v_text);
  perform private.log('custom_request', v_id, jsonb_build_object('customer', v_customer, 'type', v_type), 'web');
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS: nada se lee ni se escribe directamente; solo por funciones.
-- -----------------------------------------------------------------------------
alter table public.staff enable row level security;
alter table public.customers enable row level security;
alter table public.customer_notes enable row level security;
alter table public.customs enable row level security;
alter table public.custom_quote_lines enable row level security;
alter table public.custom_items enable row level security;
alter table public.custom_events enable row level security;
alter table public.settings enable row level security;
alter table public.customer_consents enable row level security;

revoke all on public.staff, public.customers, public.customer_notes, public.customs, public.custom_quote_lines,
  public.custom_items, public.custom_events, public.settings, public.customer_consents from anon, authenticated;
revoke all on private.audit from public, anon, authenticated;

revoke all on function public.admin_whoami(), public.admin_crm_customers(), public.admin_crm_customer(uuid),
  public.admin_crm_customs(), public.admin_crm_custom(uuid), public.admin_crm_customer_save(uuid, jsonb),
  public.admin_crm_customer_note(uuid, text), public.admin_crm_customer_forget(uuid), public.admin_crm_custom_create(jsonb),
  public.admin_crm_custom_move(uuid, text, text), public.admin_crm_custom_note(uuid, text, text),
  public.admin_crm_custom_save(uuid, jsonb), public.admin_crm_customer_consent_withdraw(uuid, text),
  public.customs_request_submit(jsonb)
  from public, anon;
-- Las admin_* las llama el usuario con su sesión: cada una comprueba rol y aal2.
grant execute on function public.admin_whoami(), public.admin_crm_customers(), public.admin_crm_customer(uuid),
  public.admin_crm_customs(), public.admin_crm_custom(uuid), public.admin_crm_customer_save(uuid, jsonb),
  public.admin_crm_customer_note(uuid, text), public.admin_crm_customer_forget(uuid), public.admin_crm_custom_create(jsonb),
  public.admin_crm_custom_move(uuid, text, text), public.admin_crm_custom_note(uuid, text, text),
  public.admin_crm_custom_save(uuid, jsonb), public.admin_crm_customer_consent_withdraw(uuid, text)
  to authenticated;
revoke all on function public.customs_request_submit(jsonb) from authenticated;
grant execute on function public.customs_request_submit(jsonb) to service_role;

revoke all on function private.staff_role(), private.require_role(text[]), private.log(text, uuid, jsonb, text),
  private.touch_customer(text, text, text, text, text, text), private.set_consent(uuid, boolean, text, text, text), private.customer_facts(public.customers),
  private.custom_summary(public.customs), private.workshop_rate(), private.assert_customer_live(uuid), private.custom_types(), private.valid_preferences(jsonb), private.diff(jsonb, jsonb), private.redact(jsonb),
  private.staff_audit(), private.custom_audit_view(uuid),
  private.customers_from_order(), private.customers_from_waitlist()
  from public, anon, authenticated;
