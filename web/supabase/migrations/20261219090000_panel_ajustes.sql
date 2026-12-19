-- =============================================================================
-- SOAPBRXND · panel · Ajustes y equipo (14)
--   - settings: envíos (shipping_peninsula_cents, shipping_free_from_cents,
--     shipping_baleares_cents), tarifa de taller (workshop_rate_cents, ya
--     existía) y datos de empresa (company). Sin fila, los valores de siempre
--     (490 / 10000 / 790 / 1200). Límites en private.settings_spec, los mismos
--     que SETTINGS_LIMITS en src/modules/settings/domain.ts.
--   - private.shipping_cents se redefine para leer settings: lo que se cobra lo
--     decide siempre la base (checkout de la tienda, del Market y de los drops).
--   - shipping_rates_public: lo único que lee la tienda (con la clave pública):
--     los tres importes de envío. La tarifa de taller y la empresa, no.
--   - staff_invites: invitaciones al equipo. NO se manda ningún correo: el panel
--     enseña el texto para pasarlo a mano. Caducan a los 7 días.
--   - admin_settings*, admin_team*, admin_invite*: solo el dueño (aal2 y activo),
--     con el antes y el después en private.audit.
--   - panel_invite_mine / panel_invite_claim: para quien acaba de entrar con el
--     código del correo. Solo dicen o canjean una invitación vigente de SU PROPIO
--     correo (y de su cuenta, si la invitación la tiene guardada); el canje
--     exige el segundo factor (aal2) y crea su fila en staff.
--   - invite_account_set / invite_accounts_stale (solo service_role): el servidor
--     ata a la invitación la cuenta de Auth que preparó y, si la invitación se
--     revoca o caduca sin canjear, sabe qué cuentas ya no sirven para borrarlas.
-- Reglas del equipo (repetidas en TS): nadie se cambia el rol ni se desactiva a
-- sí mismo y nunca queda la tienda sin un dueño activo (también por SQL: trigger
-- a prueba de carreras). Una sola entrada en el registro por cambio de staff.
-- Datos de empresa: solo para documentos internos; no salen en la tienda.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Envíos y tarifa de taller
-- -----------------------------------------------------------------------------
create or replace function private.settings_spec()
returns table (field text, key text, min_cents integer, max_cents integer, default_cents integer)
language sql immutable set search_path = '' as $$
  values ('peninsula_cents', 'shipping_peninsula_cents', 0, 5000, 490),
         ('free_from_cents', 'shipping_free_from_cents', 1000, 100000, 10000),
         ('baleares_cents', 'shipping_baleares_cents', 0, 5000, 790),
         ('workshop_rate_cents', 'workshop_rate_cents', 100, 20000, 1200)
$$;

-- Un importe guardado (entero no negativo dentro de los límites de settings_spec)
-- o, si no hay, no se entiende o está fuera de límites (una fila escrita a mano),
-- el de siempre. Lo mismo hace ratesFromPublic en TS: lo que se ve y lo que se
-- cobra coinciden siempre.
create or replace function private.setting_cents(p_key text, p_default integer)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select x.v from (select (s.value #>> '{}')::integer as v from public.settings s
                                    where s.key = p_key and jsonb_typeof(s.value) = 'number' and (s.value #>> '{}') ~ '^[0-9]{1,9}$') x
                   where not exists (select 1 from private.settings_spec() sp
                                     where sp.key = p_key and x.v not between sp.min_cents and sp.max_cents)), p_default)
$$;

create or replace function private.settings_view()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(sp.field, private.setting_cents(sp.key, sp.default_cents)) from private.settings_spec() sp
$$;

create or replace function private.company()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('legal_name', coalesce(c ->> 'legal_name', ''), 'tax_id', coalesce(c ->> 'tax_id', ''),
                            'address', coalesce(c ->> 'address', ''), 'email', coalesce(c ->> 'email', ''))
  from (select (select s.value from public.settings s where s.key = 'company' and jsonb_typeof(s.value) = 'object') as c) x
$$;

-- Mismas tarifas que src/modules/checkout/quote.ts, ahora desde Ajustes.
-- security definer: la llaman las funciones del checkout y nadie más lee settings.
create or replace function private.shipping_cents(p_zone text, p_items bigint)
returns integer language sql stable security definer set search_path = '' as $$
  select case p_zone
    when 'peninsula' then case when p_items >= private.setting_cents('shipping_free_from_cents', 10000) then 0
                               else private.setting_cents('shipping_peninsula_cents', 490) end
    when 'baleares' then private.setting_cents('shipping_baleares_cents', 790)
  end
$$;

-- La tarifa de taller (Finanzas, CRM, Market) con la misma lectura a prueba de filas rotas.
create or replace function private.workshop_rate()
returns integer language sql stable security definer set search_path = '' as $$
  select private.setting_cents('workshop_rate_cents', 1200)
$$;

-- Lo que la tienda enseña antes de pagar (precios públicos de envío).
create or replace function public.shipping_rates_public()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(sp.field, private.setting_cents(sp.key, sp.default_cents))
  from private.settings_spec() sp where sp.field <> 'workshop_rate_cents'
$$;

create or replace function public.admin_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno']);
  return private.settings_view() || jsonb_build_object('company', private.company());
end;
$$;

-- Los cuatro importes a la vez (el formulario «Envíos y taller»), todo o nada.
create or replace function public.admin_settings_save(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb := '{}'::jsonb;
  v_diff jsonb;
  sp record;
begin
  perform private.require_role(array['dueno']);
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'settings_range' using errcode = '22023';
  end if;
  for sp in select * from private.settings_spec() loop
    if jsonb_typeof(p_data -> sp.field) is distinct from 'number' or (p_data ->> sp.field) !~ '^[0-9]{1,9}$'
       or (p_data ->> sp.field)::integer not between sp.min_cents and sp.max_cents then
      raise exception 'settings_range' using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object(sp.field, (p_data ->> sp.field)::integer);
  end loop;
  perform 1 from public.settings s where s.key in (select k.key from private.settings_spec() k) for update;
  v_old := private.settings_view();
  v_diff := private.diff(v_old, v_new);
  if v_diff <> '{}'::jsonb then
    for sp in select * from private.settings_spec() loop
      insert into public.settings (key, value, updated_at) values (sp.key, v_new -> sp.field, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()
      where public.settings.value is distinct from excluded.value;
    end loop;
    perform private.log('settings_save', null, v_diff);
  end if;
  return private.settings_view() || jsonb_build_object('company', private.company());
end;
$$;

-- -----------------------------------------------------------------------------
-- Datos de empresa (presupuestos, facturas). Todo opcional; nunca públicos.
-- -----------------------------------------------------------------------------
create or replace function public.admin_settings_company_save(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_diff jsonb;
  v_name text;
  v_tax text;
  v_address text;
  v_email text;
begin
  perform private.require_role(array['dueno']);
  if p_data is null or jsonb_typeof(p_data) <> 'object'
     or exists (select 1 from jsonb_each(p_data) e where e.key in ('legal_name', 'tax_id', 'address', 'email') and jsonb_typeof(e.value) <> 'string') then
    raise exception 'invalid_company' using errcode = '22023';
  end if;
  v_name := btrim(coalesce(p_data ->> 'legal_name', ''));
  v_tax := upper(regexp_replace(coalesce(p_data ->> 'tax_id', ''), '[[:space:].-]', '', 'g'));
  v_address := btrim(coalesce(p_data ->> 'address', ''));
  v_email := lower(btrim(coalesce(p_data ->> 'email', '')));
  if char_length(v_name) > 120 or char_length(v_address) > 200 or char_length(v_email) > 254
     or v_name ~ '[[:cntrl:]]' or v_address ~ '[[:cntrl:]]'
     or (v_tax <> '' and v_tax !~ '^([0-9]{8}[A-Z]|[XYZ][0-9]{7}[A-Z]|[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J])$')
     or (v_email <> '' and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$') then
    raise exception 'invalid_company' using errcode = '22023';
  end if;
  perform 1 from public.settings s where s.key = 'company' for update;
  v_old := private.company();
  v_new := jsonb_build_object('legal_name', v_name, 'tax_id', v_tax, 'address', v_address, 'email', v_email);
  v_diff := private.diff(v_old, v_new);
  if v_diff <> '{}'::jsonb then
    insert into public.settings (key, value, updated_at) values ('company', v_new, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
    perform private.log('company_save', null, v_diff);
  end if;
  return private.settings_view() || jsonb_build_object('company', private.company());
end;
$$;

-- -----------------------------------------------------------------------------
-- Invitaciones: tabla (las funciones, más abajo)
-- -----------------------------------------------------------------------------
create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and char_length(email) <= 254
                             and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$'),
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  role text not null check (role in ('dueno', 'tienda', 'taller')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at > created_at),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  -- La cuenta de acceso preparada para esta invitación (invite_account_set). Con
  -- ella, solo esa cuenta canjea; auth_user_created dice si la creó el panel
  -- (solo esas se borran al revocar o caducar: invite_accounts_stale).
  auth_user_id uuid references auth.users (id) on delete set null,
  auth_user_created boolean not null default false,
  check (revoked_at is null or accepted_at is null)
);
create index staff_invites_email_idx on public.staff_invites (email, created_at desc);

create or replace function private.invite_row(p_i public.staff_invites)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_i.id, 'email', p_i.email, 'name', p_i.name, 'role', p_i.role,
    'created_at', p_i.created_at, 'expires_at', p_i.expires_at, 'revoked_at', p_i.revoked_at, 'accepted_at', p_i.accepted_at,
    'invited_by', (select s.name from public.staff s where s.user_id = p_i.invited_by))
$$;

-- -----------------------------------------------------------------------------
-- Equipo
-- -----------------------------------------------------------------------------
-- Nunca sin un dueño activo, venga el cambio de donde venga (panel o SQL).
-- A prueba de carreras: antes de tocar ninguna fila, cada sentencia que cambia
-- rol o activo (o borra) toma un cerrojo de transacción único (staff_owners),
-- así que dos bajadas de dueños a la vez van una detrás de otra y la segunda ve
-- (READ COMMITTED: instantánea nueva en cada consulta) que ya no queda otro
-- dueño. Además, la comprobación bloquea las filas de los otros dueños activos:
-- en REPEATABLE READ o SERIALIZABLE un cambio cruzado falla (serialización) en
-- vez de pasar. team_target toma el mismo cerrojo antes que las filas: mismo
-- orden siempre, sin bloqueos cruzados.
create or replace function private.staff_owner_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('staff_owners'));
  return null;
end;
$$;
create trigger staff_owner_lock before update of role, active or delete on public.staff
  for each statement execute function private.staff_owner_lock();

create or replace function private.staff_keep_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'dueno' and old.active and (tg_op = 'DELETE' or not (new.role = 'dueno' and new.active)) then
    perform 1 from public.staff s where s.role = 'dueno' and s.active and s.user_id <> old.user_id for update;
    if not found then
      raise exception 'last_owner' using errcode = '22023';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger staff_keep_owner before update or delete on public.staff
  for each row execute function private.staff_keep_owner();

-- Registro de staff: una sola entrada por cambio. Las funciones del panel
-- (team_role, team_active, invite_claim) ya apuntan el suyo con más contexto y
-- encienden app.staff_audited solo alrededor de su escritura; el trigger de
-- siempre (20261216090000_panel_crm.sql) queda para lo que llega por SQL directo.
create or replace function private.staff_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then jsonb_build_object('role', old.role, 'active', old.active, 'name', old.name) end;
  v_new jsonb := case when tg_op <> 'DELETE' then jsonb_build_object('role', new.role, 'active', new.active, 'name', new.name) end;
  v_diff jsonb := private.diff(v_old, v_new);
begin
  if v_diff <> '{}'::jsonb and coalesce(current_setting('app.staff_audited', true), '') <> 'on' then
    perform private.log('staff_' || lower(tg_op), coalesce(new.user_id, old.user_id), v_diff, 'trigger');
  end if;
  return null;
end;
$$;

-- Escritura de staff desde una función del panel que deja su propia entrada.
create or replace function private.staff_audited(p_on boolean)
returns void language sql security definer set search_path = '' as $$
  select set_config('app.staff_audited', case when p_on then 'on' else 'off' end, true)
$$;

-- Una persona del equipo para la tabla. «Código 2 pasos»: app TOTP verificada.
-- De auth.mfa_factors solo se mira si existe; ni el secreto ni el correo salen.
create or replace function private.member_row(p_s public.staff)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_s.user_id, 'name', p_s.name, 'role', p_s.role, 'active', p_s.active,
    'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = p_s.user_id and f.factor_type = 'totp' and f.status = 'verified'),
    'me', p_s.user_id = auth.uid())
$$;

-- Comprobaciones comunes de un cambio de rol o de activo (ya comprobado el rol
-- de quien actúa). Toma el cerrojo de los dueños (el mismo que el trigger) y
-- bloquea sus filas para que dos dueños no se bajen el uno al otro a la vez, y
-- vuelve a mirar que quien actúa sigue siendo dueño.
create or replace function private.team_target(p_user uuid, p_leaves_owner boolean)
returns public.staff language plpgsql security definer set search_path = '' as $$
declare
  v_t public.staff;
begin
  perform pg_advisory_xact_lock(hashtext('staff_owners'));
  perform 1 from public.staff s where s.role = 'dueno' and s.active order by s.user_id for update;
  perform private.require_role(array['dueno']);
  select * into v_t from public.staff s where s.user_id = p_user for update;
  if not found then
    raise exception 'unknown_member' using errcode = '22023';
  end if;
  if p_leaves_owner and v_t.role = 'dueno' and v_t.active
     and not exists (select 1 from public.staff s where s.role = 'dueno' and s.active and s.user_id <> p_user) then
    raise exception 'last_owner' using errcode = '22023';
  end if;
  if p_user = auth.uid() then
    raise exception 'self_change' using errcode = '22023';
  end if;
  return v_t;
end;
$$;

create or replace function public.admin_team()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno']);
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(private.member_row(s) order by s.active desc, array_position(array['dueno', 'tienda', 'taller'], s.role), s.name, s.user_id)
                         from public.staff s), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(x.r order by x.created_at desc)
                         from (select private.invite_row(i) as r, i.created_at from public.staff_invites i
                               where i.revoked_at is null and i.accepted_at is null
                               order by i.created_at desc limit 50) x), '[]'::jsonb));
end;
$$;

create or replace function public.admin_team_set_role(p_user uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.staff;
  v_before text;
begin
  perform private.require_role(array['dueno']);
  if p_role is null or p_role not in ('dueno', 'tienda', 'taller') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  v_t := private.team_target(p_user, p_role <> 'dueno');
  v_before := v_t.role;
  if v_before <> p_role then
    perform private.staff_audited(true);
    update public.staff set role = p_role where user_id = p_user returning * into v_t;
    perform private.staff_audited(false);
    perform private.log('team_role', p_user,
      private.diff(jsonb_build_object('rol', v_before), jsonb_build_object('rol', p_role)) || jsonb_build_object('nombre', v_t.name));
  end if;
  return private.member_row(v_t);
end;
$$;

-- Desactivar corta el acceso aunque tenga sesión (require_role mira «active»).
create or replace function public.admin_team_set_active(p_user uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.staff;
  v_before boolean;
begin
  perform private.require_role(array['dueno']);
  if p_active is null then
    raise exception 'unknown_member' using errcode = '22023';
  end if;
  v_t := private.team_target(p_user, not p_active);
  v_before := v_t.active;
  if v_before <> p_active then
    perform private.staff_audited(true);
    update public.staff set active = p_active where user_id = p_user returning * into v_t;
    perform private.staff_audited(false);
    perform private.log('team_active', p_user,
      private.diff(jsonb_build_object('activo', v_before), jsonb_build_object('activo', p_active)) || jsonb_build_object('nombre', v_t.name));
  end if;
  return private.member_row(v_t);
end;
$$;

-- -----------------------------------------------------------------------------
-- Invitaciones (sin correo)
-- -----------------------------------------------------------------------------
create or replace function public.admin_invite_create(p_email text, p_name text, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  v_i public.staff_invites;
begin
  perform private.require_role(array['dueno']);
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$'
     or char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]'
     or p_role is null or p_role not in ('dueno', 'tienda', 'taller') then
    raise exception 'invalid_invite' using errcode = '22023';
  end if;
  -- Una invitación por correo a la vez, aunque dos dueños inviten a la vez.
  perform pg_advisory_xact_lock(hashtext('staff_invite:' || v_email));
  if exists (select 1 from public.staff s join auth.users u on u.id = s.user_id where lower(btrim(u.email)) = v_email) then
    raise exception 'already_staff' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_invites i
             where i.email = v_email and i.revoked_at is null and i.accepted_at is null and i.expires_at > now()) then
    raise exception 'invite_exists' using errcode = '22023';
  end if;
  insert into public.staff_invites (email, name, role, invited_by, expires_at)
  values (v_email, v_name, p_role, auth.uid(), now() + interval '7 days')
  returning * into v_i;
  perform private.log('invite_create', v_i.id,
    private.diff('{}'::jsonb, jsonb_build_object('correo', v_email, 'nombre', v_name, 'rol', p_role, 'caduca', v_i.expires_at)));
  return private.invite_row(v_i);
end;
$$;

create or replace function public.admin_invite_revoke(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_i public.staff_invites;
begin
  perform private.require_role(array['dueno']);
  select * into v_i from public.staff_invites i where i.id = p_id for update;
  if not found then
    raise exception 'unknown_invite' using errcode = '22023';
  end if;
  if v_i.revoked_at is not null or v_i.accepted_at is not null then
    raise exception 'invite_closed' using errcode = '22023';
  end if;
  update public.staff_invites set revoked_at = now(), revoked_by = auth.uid() where id = p_id returning * into v_i;
  perform private.log('invite_revoke', p_id,
    private.diff(jsonb_build_object('estado', 'pendiente'), jsonb_build_object('estado', 'revocada')) || jsonb_build_object('correo', v_i.email));
  return private.invite_row(v_i);
end;
$$;

-- El correo de quien llama, solo si Auth lo da por confirmado (el código del correo lo confirma).
create or replace function private.my_confirmed_email()
returns text language sql stable security definer set search_path = '' as $$
  select lower(btrim(u.email)) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- Tras el código del correo (aal1): ¿tengo una invitación vigente? Solo sí o no,
-- solo de uno mismo y solo para quien aún no está en el equipo.
create or replace function public.panel_invite_mine()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and not exists (select 1 from public.staff s where s.user_id = auth.uid())
    and exists (select 1 from public.staff_invites i
                where i.email = private.my_confirmed_email() and (i.auth_user_id is null or i.auth_user_id = auth.uid())
                  and i.revoked_at is null and i.accepted_at is null and i.expires_at > now())
$$;

-- Tras el segundo factor (aal2): canjea la invitación vigente de su propio correo
-- y crea su fila en staff con el nombre y el rol de la invitación. Si la
-- invitación tiene guardada su cuenta de acceso, solo esa cuenta la canjea
-- (aunque otra llegara a tener el mismo correo).
create or replace function public.panel_invite_claim()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_i public.staff_invites;
begin
  if v_uid is null or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff s where s.user_id = v_uid) then
    raise exception 'already_staff' using errcode = '22023';
  end if;
  v_email := private.my_confirmed_email();
  select * into v_i from public.staff_invites i
  where v_email is not null and i.email = v_email and (i.auth_user_id is null or i.auth_user_id = v_uid)
    and i.revoked_at is null and i.accepted_at is null and i.expires_at > now()
  order by i.created_at desc limit 1
  for update;
  if not found then
    raise exception 'no_invite' using errcode = '42501';
  end if;
  perform private.staff_audited(true);
  insert into public.staff (user_id, name, role) values (v_uid, v_i.name, v_i.role);
  perform private.staff_audited(false);
  update public.staff_invites set accepted_at = now(), accepted_by = v_uid where id = v_i.id;
  perform private.log('invite_claim', v_i.id,
    private.diff(jsonb_build_object('estado', 'pendiente'), jsonb_build_object('estado', 'aceptada'))
    || jsonb_build_object('correo', v_email, 'rol', v_i.role));
  return jsonb_build_object('name', v_i.name, 'role', v_i.role);
end;
$$;

-- -----------------------------------------------------------------------------
-- Cuenta de acceso de la invitación (solo la clave de servicio, desde el servidor:
-- src/modules/settings/provision.ts, después de que admin_invite_create o
-- admin_invite_revoke hayan aceptado al dueño).
-- -----------------------------------------------------------------------------
-- Guarda en la invitación la cuenta preparada: la que devolvió createUser
-- (p_created) o, si ya existía, la que tiene el correo guardado. El correo de la
-- cuenta tiene que ser el de la invitación y la invitación seguir vigente.
create or replace function public.invite_account_set(p_invite uuid, p_user uuid, p_created boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_i public.staff_invites;
  v_uid uuid;
  v_email text;
begin
  select * into v_i from public.staff_invites i where i.id = p_invite for update;
  if not found then
    raise exception 'unknown_invite' using errcode = '22023';
  end if;
  if v_i.revoked_at is not null or v_i.accepted_at is not null or v_i.expires_at <= now() then
    raise exception 'invite_closed' using errcode = '22023';
  end if;
  select u.id, lower(btrim(u.email)) into v_uid, v_email from auth.users u
  where (p_user is not null and u.id = p_user) or (p_user is null and lower(btrim(u.email)) = v_i.email)
  order by u.id limit 1;
  if v_uid is null or v_email is distinct from v_i.email then
    raise exception 'account_mismatch' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff s where s.user_id = v_uid) then
    raise exception 'already_staff' using errcode = '22023';
  end if;
  update public.staff_invites
  set auth_user_id = v_uid, auth_user_created = coalesce(p_created, false) and p_user is not null
  where id = p_invite;
  perform private.log('invite_account', p_invite,
    private.diff(jsonb_build_object('cuenta', null), jsonb_build_object('cuenta', 'preparada'))
    || jsonb_build_object('creada', coalesce(p_created, false) and p_user is not null));
end;
$$;

-- Cuentas que el panel preparó para invitaciones revocadas o caducadas sin
-- canjear y que ya no sirven: sin fila en staff, sin ninguna invitación
-- aceptada y sin otra invitación vigente para esa cuenta o su correo. El
-- servidor las borra con la API de administración (deleteUser); al borrarlas,
-- la invitación se queda sin cuenta (on delete set null). Como mucho 20 por vez.
create or replace function public.invite_accounts_stale()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct i.auth_user_id from public.staff_invites i
  join auth.users u on u.id = i.auth_user_id
  where i.auth_user_created and i.accepted_at is null and (i.revoked_at is not null or i.expires_at <= now())
    and not exists (select 1 from public.staff s where s.user_id = i.auth_user_id)
    and not exists (select 1 from public.staff_invites j
                    where j.accepted_at is not null and (j.accepted_by = i.auth_user_id or j.auth_user_id = i.auth_user_id))
    and not exists (select 1 from public.staff_invites j
                    where (j.auth_user_id = i.auth_user_id or j.email = lower(btrim(u.email)))
                      and j.revoked_at is null and j.accepted_at is null and j.expires_at > now())
  limit 20
$$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS: las tablas no se leen ni se escriben directamente.
-- -----------------------------------------------------------------------------
alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from public, anon, authenticated;

revoke all on function public.admin_settings(), public.admin_settings_save(jsonb), public.admin_settings_company_save(jsonb),
  public.admin_team(), public.admin_team_set_role(uuid, text), public.admin_team_set_active(uuid, boolean),
  public.admin_invite_create(text, text, text), public.admin_invite_revoke(uuid),
  public.panel_invite_mine(), public.panel_invite_claim(), public.shipping_rates_public()
  from public, anon, authenticated;
-- Las admin_* comprueban dueño, aal2 y activo; las panel_invite_* solo miran lo propio.
grant execute on function public.admin_settings(), public.admin_settings_save(jsonb), public.admin_settings_company_save(jsonb),
  public.admin_team(), public.admin_team_set_role(uuid, text), public.admin_team_set_active(uuid, boolean),
  public.admin_invite_create(text, text, text), public.admin_invite_revoke(uuid),
  public.panel_invite_mine(), public.panel_invite_claim()
  to authenticated;
-- La cuenta de acceso de la invitación: solo la clave de servicio (servidor).
revoke all on function public.invite_account_set(uuid, uuid, boolean), public.invite_accounts_stale() from public, anon, authenticated;
grant execute on function public.invite_account_set(uuid, uuid, boolean), public.invite_accounts_stale() to service_role;
-- La tienda lee las tarifas en el servidor con la clave pública (rol anon), como
-- los textos publicados: solo anon (ni authenticated ni service_role, que no la usan).
revoke all on function public.shipping_rates_public() from service_role;
grant execute on function public.shipping_rates_public() to anon;

revoke all on function private.settings_spec(), private.setting_cents(text, integer), private.settings_view(), private.company(),
  private.staff_owner_lock(), private.staff_keep_owner(), private.staff_audited(boolean), private.member_row(public.staff), private.team_target(uuid, boolean), private.invite_row(public.staff_invites),
  private.my_confirmed_email()
  from public, anon, authenticated;
