-- =============================================================================
-- SOAPBRXND · panel · Customs, bloque 3: presupuesto y enlaces de pago
--   - admin_crm_quote_company: datos de empresa (Ajustes) para el presupuesto
--     del custom, que pueden imprimir dueño y tienda. Sin NIF salvo que el
--     dueño lo active (ajuste «quote_show_tax_id»; hoy no hay interruptor en el
--     panel y no está activado).
--   - Enlaces de pago del custom (Stripe Payment Link, solo modo test): la señal
--     o, con la señal cobrada, el pendiente. Uno vigente por importe. Escritura
--     solo por admin_crm_payment_link_* (dueño y tienda, aal2, auditadas) y el
--     cobro, por customs_payment_from_stripe (webhook, solo service_role,
--     idempotente por stripe_events; el importe cobrado lo dice Stripe).
--   - Las reglas de paso de fase pasan a private.custom_move para que el
--     webhook use la misma regla que el panel (admin_crm_custom_move la llama).
-- Diseño: canvas Custom.dc.html (botones «Presupuesto PDF» y «Enviar enlace de pago»).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Presupuesto: datos de empresa
-- -----------------------------------------------------------------------------
create or replace function public.admin_crm_quote_company()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_company jsonb;
  v_show boolean;
begin
  -- Primero el control de rol; después se leen los ajustes.
  perform private.require_role(array['dueno', 'tienda']);
  v_company := private.company();
  v_show := coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'quote_show_tax_id'), false);
  return jsonb_build_object(
    'legal_name', v_company ->> 'legal_name', 'address', v_company ->> 'address', 'email', v_company ->> 'email',
    'tax_id', case when v_show and v_company ->> 'tax_id' <> '' then v_company ->> 'tax_id' end,
    'show_tax_id', v_show);
end;
$$;

-- -----------------------------------------------------------------------------
-- Importes en texto («1.450 €», «1.198,35 €»), como euros() de src/modules/crm/domain.ts
-- -----------------------------------------------------------------------------
create or replace function private.euros_text(p_cents integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_cents < 0 then '−' else '' end
    || regexp_replace((abs(p_cents) / 100)::text, '(\d)(?=(?:\d{3})+$)', '\1.', 'g')
    || case when abs(p_cents) % 100 <> 0 then ',' || lpad((abs(p_cents) % 100)::text, 2, '0') else '' end
    || ' €'
$$;

-- -----------------------------------------------------------------------------
-- Reglas de paso de fase (las de admin_crm_custom_move de 20261216090000_panel_crm.sql,
-- sin cambios) en una función privada: la usan el panel (con rol) y el webhook.
-- Mismas reglas que canMove() en src/modules/crm/domain.ts.
-- -----------------------------------------------------------------------------
create or replace function private.custom_move(p_id uuid, p_stage text, p_reason text, p_origin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customs;
  v_order text[] := array['solicitud', 'briefing', 'presupuesto', 'senal', 'produccion', 'entregado', 'cobrado'];
  v_from text;
begin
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
  perform private.log('custom_move', p_id, jsonb_build_object('stage', jsonb_build_object('antes', v_from, 'despues', p_stage)), p_origin);
  return private.custom_summary(v_c);
end;
$$;

-- Mover de fase desde el panel (el tablero arrastra; la ficha tiene su formulario).
create or replace function public.admin_crm_custom_move(p_id uuid, p_stage text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return private.custom_move(p_id, p_stage, p_reason, 'panel');
end;
$$;

-- -----------------------------------------------------------------------------
-- Enlaces de pago
-- -----------------------------------------------------------------------------
create table public.custom_payment_links (
  id uuid primary key default gen_random_uuid(),
  custom_id uuid not null references public.customs (id) on delete cascade,
  kind text not null check (kind in ('senal', 'final')),
  -- Stripe no cobra menos de 0,50 € en euros.
  amount_cents integer not null check (amount_cents between 50 and 10000000),
  stripe_link_id text not null unique check (stripe_link_id ~ '^plink_[A-Za-z0-9_]{1,200}$'),
  -- Solo enlaces de Stripe: el panel enseña esta URL para pasársela al cliente.
  url text not null check (url ~ '^https://buy\.stripe\.com/[A-Za-z0-9_-]{1,200}$'),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz,
  deactivated_by uuid,
  -- El cobro, tal y como lo dice Stripe (webhook).
  paid_at timestamptz,
  paid_cents integer check (paid_cents >= 0),
  stripe_session_id text check (char_length(stripe_session_id) <= 255),
  stripe_payment_intent text check (char_length(stripe_payment_intent) <= 255),
  stripe_event_id text check (char_length(stripe_event_id) <= 255),
  -- Divisa e importe (en su unidad mínima) de la sesión de Stripe: con Adaptive Pricing el
  -- cliente puede pagar en su moneda. paid_cents es siempre el importe en euros (o null).
  paid_currency text check (paid_currency ~ '^[a-z]{3}$'),
  paid_amount integer check (paid_amount >= 0),
  -- Cobro para revisar a mano: 'divisa' (sin importe en euros: ni señal ni fase apuntadas) o
  -- 'fase' (cobro apuntado, pero el encargo no pudo cambiar de fase).
  review text check (review in ('divisa', 'fase')),
  -- Lo reembolsado de ese cobro según Stripe (reembolsos hechos en el Dashboard de Stripe).
  refunded_cents integer not null default 0 check (refunded_cents >= 0)
);
-- Uno vigente (activo y sin pagar) por custom, tipo e importe.
create unique index custom_payment_links_live_idx on public.custom_payment_links (custom_id, kind, amount_cents) where active and paid_at is null;
create index custom_payment_links_custom_idx on public.custom_payment_links (custom_id, created_at desc);

-- El evento de Stripe dice también a qué custom se apuntó (como order_id para los pedidos).
alter table public.stripe_events add column custom_id uuid references public.customs (id) on delete set null;

-- Qué toca cobrar: la señal (la pactada o la mitad) o, con la señal cobrada, el
-- pendiente. Mismo cálculo que paymentDue() en src/modules/crm/payment-link.ts.
create or replace function private.custom_due(p_c public.customs)
returns jsonb language sql stable set search_path = '' as $$
  select case
    when p_c.quote_cents is null or p_c.quote_cents <= 0 or p_c.stage in ('perdido', 'cobrado') or p_c.paid_at is not null then null
    when d.kind = 'senal' and d.deposit >= 50 then jsonb_build_object('kind', 'senal', 'amount_cents', d.deposit)
    when d.kind = 'final' and p_c.quote_cents - d.deposit >= 50 then jsonb_build_object('kind', 'final', 'amount_cents', p_c.quote_cents - d.deposit)
  end
  from (select coalesce(p_c.deposit_cents, round(p_c.quote_cents / 2.0)::integer) as deposit,
               case when p_c.deposit_paid_at is null then 'senal' else 'final' end as kind) d
$$;

-- Lo que se ve en el panel (con el nombre de quien lo creó o desactivó).
create or replace function private.payment_link_row(p_l public.custom_payment_links)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_l.id, 'kind', p_l.kind, 'amount_cents', p_l.amount_cents, 'url', p_l.url,
    'stripe_link_id', p_l.stripe_link_id, 'active', p_l.active, 'created_at', p_l.created_at,
    'created_by', (select s.name from public.staff s where s.user_id = p_l.created_by),
    'deactivated_at', p_l.deactivated_at,
    'deactivated_by', (select s.name from public.staff s where s.user_id = p_l.deactivated_by),
    'paid_at', p_l.paid_at, 'paid_cents', p_l.paid_cents, 'refunded_cents', p_l.refunded_cents,
    'paid_currency', p_l.paid_currency, 'paid_amount', p_l.paid_amount, 'review', p_l.review)
$$;

-- Lo que se compara en el registro (antes/después).
create or replace function private.payment_link_audit(p_l public.custom_payment_links)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_l.id is null then null else jsonb_build_object('enlace', p_l.id, 'kind', p_l.kind, 'amount_cents', p_l.amount_cents,
    'stripe_link_id', p_l.stripe_link_id, 'active', p_l.active, 'paid_at', p_l.paid_at, 'paid_cents', p_l.paid_cents,
    'refunded_cents', p_l.refunded_cents, 'paid_currency', p_l.paid_currency, 'paid_amount', p_l.paid_amount, 'review', p_l.review) end
$$;

-- Lo que el cobro cambia en el custom (antes/después en el registro).
create or replace function private.custom_payment_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('stage', c.stage, 'deposit_cents', c.deposit_cents, 'deposit_paid_at', c.deposit_paid_at, 'paid_at', c.paid_at)
  from public.customs c where c.id = p_id
$$;

create or replace function public.admin_crm_payment_links(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_c public.customs;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customs where id = p_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'due', private.custom_due(v_c),
    'links', coalesce((select jsonb_agg(private.payment_link_row(l) order by l.created_at desc, l.id)
                       from public.custom_payment_links l where l.custom_id = v_c.id), '[]'::jsonb));
end;
$$;

-- Guarda el enlace que acaba de crear el panel en Stripe. Una vez por importe:
-- si ya hay uno vigente para ese tipo e importe (o es el mismo de Stripe), lo devuelve.
create or replace function public.admin_crm_payment_link_save(p_custom uuid, p_kind text, p_amount integer, p_stripe_id text, p_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customs;
  v_due jsonb;
  v_l public.custom_payment_links;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_c from public.customs where id = p_custom for update;
  if not found then
    raise exception 'unknown_custom' using errcode = '22023';
  end if;
  perform private.assert_customer_live(v_c.customer_id);
  v_due := private.custom_due(v_c);
  if v_due is null then
    raise exception 'nothing_due' using errcode = '22023';
  end if;
  if p_kind is distinct from v_due ->> 'kind' or p_amount is distinct from (v_due ->> 'amount_cents')::integer then
    raise exception 'amount_mismatch' using errcode = '22023';
  end if;
  if coalesce(p_stripe_id, '') !~ '^plink_[A-Za-z0-9_]{1,200}$' or coalesce(p_url, '') !~ '^https://buy\.stripe\.com/[A-Za-z0-9_-]{1,200}$' then
    raise exception 'invalid_link' using errcode = '22023';
  end if;
  select * into v_l from public.custom_payment_links
  where (custom_id = p_custom and kind = p_kind and amount_cents = p_amount and active and paid_at is null) or stripe_link_id = p_stripe_id
  order by (stripe_link_id = p_stripe_id) desc limit 1;
  if found then
    return jsonb_build_object('status', 'existing', 'link', private.payment_link_row(v_l));
  end if;
  insert into public.custom_payment_links (custom_id, kind, amount_cents, stripe_link_id, url, created_by)
  values (p_custom, p_kind, p_amount, p_stripe_id, p_url, auth.uid())
  returning * into v_l;
  insert into public.custom_events (custom_id, kind, body, author)
  values (p_custom, 'pago', 'Enlace de pago creado (' || case p_kind when 'senal' then 'señal' else 'pago final' end || '): '
          || private.euros_text(p_amount) || '. No se ha enviado ningún correo.', auth.uid());
  update public.customs set updated_at = now() where id = p_custom;
  perform private.log('payment_link_create', p_custom, private.diff(null, private.payment_link_audit(v_l)));
  return jsonb_build_object('status', 'created', 'link', private.payment_link_row(v_l));
end;
$$;

-- Desactivar (el panel ya lo ha desactivado en Stripe). También con la ficha borrada.
create or replace function public.admin_crm_payment_link_deactivate(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_old public.custom_payment_links;
  v_new public.custom_payment_links;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select * into v_old from public.custom_payment_links where id = p_id for update;
  if not found then
    raise exception 'unknown_link' using errcode = '22023';
  end if;
  if not v_old.active then
    return jsonb_build_object('status', 'already_inactive', 'link', private.payment_link_row(v_old));
  end if;
  update public.custom_payment_links set active = false, deactivated_at = now(), deactivated_by = auth.uid()
  where id = p_id returning * into v_new;
  insert into public.custom_events (custom_id, kind, body, author)
  values (v_new.custom_id, 'pago', 'Enlace de pago de ' || private.euros_text(v_new.amount_cents) || ' desactivado.', auth.uid());
  perform private.log('payment_link_deactivate', v_new.custom_id,
    private.diff(private.payment_link_audit(v_old), private.payment_link_audit(v_new)) || jsonb_build_object('enlace', v_new.id));
  return jsonb_build_object('status', 'deactivated', 'link', private.payment_link_row(v_new));
end;
$$;

-- Importe en otra divisa, para leerlo («USD 780.00»). Sin decimales en las divisas que no los tienen.
create or replace function private.money_text(p_currency text, p_amount integer)
returns text language sql immutable set search_path = '' as $$
  select upper(coalesce(p_currency, '?')) || ' ' || case
    when lower(p_currency) in ('bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf')
      then p_amount::text
    else to_char(p_amount / 100.0, 'FM999999990.00') end
$$;

-- checkout.session.completed de un Payment Link del panel (webhook, clave de servicio).
-- Idempotente por evento (stripe_events). El importe cobrado es el de Stripe, en euros:
-- p_amount_eur es amount_total si la sesión va en euros o, si Stripe la ha convertido
-- (Adaptive Pricing), el importe de origen en euros; null si no hay importe en euros.
-- 'unknown_link': el enlace aún no está guardado (no se marca el evento: Stripe reintenta).
-- 'duplicate', 'already_paid' (otro pago por un enlace ya cobrado: a revisar), 'needs_review'
-- (cobro sin importe en euros: se apunta en el enlace para revisarlo, sin tocar la señal ni la
-- fase) o 'recorded'.
-- Señal: apunta la señal cobrada y, si estaba en «presupuesto», pasa a «senal» por la misma
-- regla que el panel. Pago final: queda cobrado y, si estaba «entregado», pasa a «cobrado».
-- Con la ficha del cliente borrada se apunta el dinero y la fase no cambia (salvo cerrar la cuenta).
create or replace function public.customs_payment_from_stripe(
  p_event_id text, p_payment_link text, p_session text, p_amount_total integer, p_payment_intent text,
  p_currency text, p_amount_eur integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_l public.custom_payment_links;
  v_new public.custom_payment_links;
  v_c public.customs;
  v_before jsonb;
  v_live boolean;
  v_moved boolean := false;
  v_body text;
  v_to text;
  v_move_error text;
  v_cur text := case when lower(p_currency) ~ '^[a-z]{3}$' then lower(p_currency) end;
begin
  if p_event_id is null or p_payment_link is null or p_amount_total is null or p_amount_total < 0 or p_amount_eur < 0 then
    return jsonb_build_object('status', 'ignored');
  end if;
  select * into v_l from public.custom_payment_links where stripe_link_id = p_payment_link for update;
  if not found then
    return jsonb_build_object('status', 'unknown_link');
  end if;
  insert into public.stripe_events (id, type, custom_id) values (p_event_id, 'checkout.session.completed', v_l.custom_id)
  on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if v_l.paid_at is not null then
    insert into public.custom_events (custom_id, kind, body)
    values (v_l.custom_id, 'pago', 'Otro pago por un enlace ya cobrado: '
            || coalesce(private.euros_text(p_amount_eur), private.money_text(v_cur, p_amount_total)) || '. Revísalo en Stripe.');
    perform private.log('custom_payment_extra', v_l.custom_id,
      jsonb_build_object('enlace', v_l.id, 'importe_stripe', p_amount_total, 'divisa', v_cur, 'evento', p_event_id), 'trigger');
    return jsonb_build_object('status', 'already_paid', 'custom_id', v_l.custom_id);
  end if;

  if p_amount_eur is null then
    -- Sin importe en euros no se apunta nada en el encargo: lo revisa el equipo en Stripe.
    update public.custom_payment_links set paid_at = now(), paid_cents = null, paid_currency = v_cur, paid_amount = p_amount_total,
      active = false, review = 'divisa',
      stripe_session_id = left(p_session, 255), stripe_payment_intent = left(p_payment_intent, 255), stripe_event_id = left(p_event_id, 255)
    where id = v_l.id returning * into v_new;
    insert into public.custom_events (custom_id, kind, body)
    values (v_l.custom_id, 'pago', 'Cobro por enlace en otra divisa (' || private.money_text(v_cur, p_amount_total)
            || '): revísalo en Stripe. No se ha apuntado la señal ni cambiado la fase.');
    update public.customs set updated_at = now() where id = v_l.custom_id;
    perform private.log('custom_payment_review', v_l.custom_id,
      private.diff(private.payment_link_audit(v_l), private.payment_link_audit(v_new)) || jsonb_build_object('evento', p_event_id), 'trigger');
    return jsonb_build_object('status', 'needs_review', 'custom_id', v_l.custom_id, 'kind', v_l.kind, 'currency', v_cur);
  end if;

  select * into v_c from public.customs where id = v_l.custom_id for update;
  v_before := private.custom_payment_view(v_c.id);
  v_live := exists (select 1 from public.customers where id = v_c.customer_id and anonymized_at is null);
  update public.custom_payment_links set paid_at = now(), paid_cents = p_amount_eur, paid_currency = v_cur, paid_amount = p_amount_total,
    active = false,
    stripe_session_id = left(p_session, 255), stripe_payment_intent = left(p_payment_intent, 255), stripe_event_id = left(p_event_id, 255)
  where id = v_l.id returning * into v_new;

  if v_l.kind = 'senal' then
    if v_c.deposit_paid_at is null then
      update public.customs set deposit_paid_at = now(), deposit_cents = p_amount_eur, updated_at = now() where id = v_c.id;
    end if;
    v_to := case when v_c.stage = 'presupuesto' and v_live then 'senal' end;
    v_body := 'Señal cobrada por enlace de pago: ';
  else
    if v_c.paid_at is null then
      update public.customs set paid_at = now(), updated_at = now() where id = v_c.id;
    end if;
    v_to := case when v_c.stage = 'entregado' then 'cobrado' end;
    v_body := 'Pago final cobrado por enlace de pago: ';
  end if;
  insert into public.custom_events (custom_id, kind, body)
  values (v_c.id, 'pago', v_body || private.euros_text(p_amount_eur)
          || case when p_amount_eur <> v_l.amount_cents
               then ' (lo dice Stripe; el enlace era de ' || private.euros_text(v_l.amount_cents) || ').' else '.' end);
  if v_to is not null then
    -- La misma regla que el panel. Si dice que no (p. ej. vaciaron el presupuesto), el cobro
    -- se queda apuntado igual: no se mueve y queda para revisar.
    begin
      perform private.custom_move(v_c.id, v_to, null, 'trigger');
      v_moved := true;
    exception when sqlstate '22023' then
      v_move_error := left(sqlerrm, 60);
    end;
    if v_move_error is not null then
      update public.custom_payment_links set review = 'fase' where id = v_l.id returning * into v_new;
      insert into public.custom_events (custom_id, kind, body)
      values (v_c.id, 'pago', 'Cobro apuntado, pero el encargo no ha podido pasar a «' || v_to || '» (' || v_move_error || '): revísalo y muévelo a mano.');
    end if;
  end if;
  perform private.log('custom_payment', v_c.id,
    private.diff(v_before, private.custom_payment_view(v_c.id))
      || jsonb_build_object('enlace', v_l.id, 'tipo', v_l.kind, 'importe_stripe', p_amount_eur, 'divisa', v_cur, 'evento', p_event_id,
                            'fase_sin_mover', v_move_error,
                            'enlace_cambios', private.diff(private.payment_link_audit(v_l), private.payment_link_audit(v_new))), 'trigger');
  return jsonb_build_object('status', 'recorded', 'custom_id', v_c.id, 'kind', v_l.kind, 'amount_cents', p_amount_eur, 'moved', v_moved,
                            'review', v_new.review);
end;
$$;

-- -----------------------------------------------------------------------------
-- Reembolsos de un cobro por enlace. El panel solo reembolsa pedidos: estos se hacen
-- en el Dashboard de Stripe y llegan por el webhook (refund.* / charge.refunded) con el
-- payment intent del enlace. Idempotente por evento (stripe_events) y por reembolso.
-- -----------------------------------------------------------------------------
create table public.custom_refunds (
  stripe_refund_id text primary key check (char_length(stripe_refund_id) between 1 and 255),
  link_id uuid not null references public.custom_payment_links (id) on delete cascade,
  custom_id uuid not null references public.customs (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  -- Divisa del reembolso (la del payment intent): con Adaptive Pricing puede no ser el euro, y
  -- entonces amount_cents va en esa divisa y no se suma a refunded_cents (queda a revisar).
  currency text not null default 'eur' check (currency ~ '^[a-z]{3}$'),
  status text not null check (status in ('succeeded', 'pending', 'requires_action', 'failed', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index custom_refunds_link_idx on public.custom_refunds (link_id);

-- El dinero devuelto se apunta (importe de Stripe) en el enlace y en el historial; la
-- señal, lo pendiente y la fase no cambian solos (lo decide el equipo). Un reembolso en
-- otra divisa (Adaptive Pricing) no se suma como euros: se guarda con su divisa, queda en
-- el historial «a revisar» ('needs_review') y el resultado lleva review = 'divisa'.
-- 'unknown_payment': el pago no es de ningún enlace, pero puede ser de un cobro que aún
-- no ha llegado; reason dice por qué: 'pending_order' (hay un pedido de la tienda esperando
-- el cobro: el webhook pide el reintento con el plazo largo de Stripe, como antes) o
-- 'live_link' (solo un enlace vigente sin cobrar: plazo corto). 'ignored': no es de la
-- tienda ni de un custom (200). 'duplicate' o 'refund_seen' con el resultado de cada reembolso.
create or replace function public.customs_refund_from_stripe(p_event_id text, p_type text, p_payment_intent text, p_refunds jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_l public.custom_payment_links;
  v_new public.custom_payment_links;
  v_r jsonb;
  v_id text;
  v_amount integer;
  v_status text;
  v_old text;
  v_res text;
  v_cur text;
  v_old_cur text;
  v_foreign boolean := false;
  v_delta integer := 0;
  v_done jsonb := '[]'::jsonb;
begin
  if p_event_id is null or p_payment_intent is null then
    return jsonb_build_object('status', 'ignored');
  end if;
  select * into v_l from public.custom_payment_links where stripe_payment_intent = p_payment_intent for update;
  if not found then
    -- Un pedido pendiente manda: su reembolso no se puede perder por el plazo corto de los enlaces.
    if exists (select 1 from public.orders o where o.status = 'pending' and o.stripe_session_id is not null) then
      return jsonb_build_object('status', 'unknown_payment', 'reason', 'pending_order');
    end if;
    if exists (select 1 from public.custom_payment_links l where l.active and l.paid_at is null) then
      return jsonb_build_object('status', 'unknown_payment', 'reason', 'live_link');
    end if;
    return jsonb_build_object('status', 'ignored');
  end if;
  insert into public.stripe_events (id, type, custom_id) values (p_event_id, left(coalesce(p_type, 'refund'), 100), v_l.custom_id)
  on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate', 'custom_id', v_l.custom_id);
  end if;
  for v_r in select * from jsonb_array_elements(case when jsonb_typeof(p_refunds) = 'array' then p_refunds else '[]'::jsonb end) loop
    v_id := nullif(v_r ->> 'id', '');
    v_status := coalesce(v_r ->> 'status', 'succeeded');
    v_amount := case when (v_r ->> 'amount') ~ '^[0-9]{1,9}$' then (v_r ->> 'amount')::integer end;
    -- Sin divisa (eventos viejos o de prueba), euros.
    v_cur := lower(coalesce(nullif(v_r ->> 'currency', ''), 'eur'));
    if v_id is null or char_length(v_id) > 255 or coalesce(v_amount, 0) <= 0 or v_cur !~ '^[a-z]{3}$'
       or v_status not in ('succeeded', 'pending', 'requires_action', 'failed', 'canceled') then
      v_res := 'invalid_refund';
    else
      select f.status, f.currency into v_old, v_old_cur from public.custom_refunds f where f.stripe_refund_id = v_id;
      if v_old = v_status or v_old in ('failed', 'canceled')
         or (v_old = 'succeeded' and v_status in ('pending', 'requires_action'))
         or (v_old in ('pending', 'requires_action') and v_status in ('pending', 'requires_action')) then
        -- Ya visto, o llega tarde: un reembolso fallido no resucita y uno hecho no vuelve a «en curso».
        v_res := 'duplicate';
      else
        insert into public.custom_refunds (stripe_refund_id, link_id, custom_id, amount_cents, currency, status)
        values (v_id, v_l.id, v_l.custom_id, v_amount, v_cur, v_status)
        on conflict (stripe_refund_id) do update set status = excluded.status, updated_at = now();
        -- La divisa con la que se apuntó manda (un reembolso no cambia de divisa).
        v_cur := coalesce(v_old_cur, v_cur);
        if v_status = 'succeeded' and v_cur <> 'eur' then
          -- Otra divisa: no se suma como euros; lo revisa el equipo en Stripe.
          v_foreign := true;
          v_res := 'needs_review';
          insert into public.custom_events (custom_id, kind, body)
          values (v_l.custom_id, 'pago', 'Reembolso en Stripe en otra divisa (' || private.money_text(v_cur, v_amount)
                  || '): revísalo en Stripe. No se suma a lo reembolsado en euros.');
        elsif v_status = 'succeeded' then
          v_delta := v_delta + v_amount;
          v_res := 'recorded';
          insert into public.custom_events (custom_id, kind, body)
          values (v_l.custom_id, 'pago', 'Reembolso en Stripe: ' || private.euros_text(v_amount) || '. Revisa la señal y lo pendiente: el panel no los cambia solo.');
        elsif v_status in ('failed', 'canceled') then
          if v_old = 'succeeded' and v_cur = 'eur' then
            v_delta := v_delta - v_amount;
          end if;
          v_res := 'failed';
          insert into public.custom_events (custom_id, kind, body)
          values (v_l.custom_id, 'pago', 'Reembolso de ' || case when v_cur = 'eur' then private.euros_text(v_amount) else private.money_text(v_cur, v_amount) end
                  || ' fallido o cancelado en Stripe: revísalo en Stripe.');
        else
          v_res := 'pending';
        end if;
      end if;
    end if;
    v_done := v_done || (jsonb_build_object('id', v_id, 'result', v_res)
                         || case when v_res <> 'invalid_refund' and v_cur <> 'eur' then jsonb_build_object('divisa', v_cur) else '{}'::jsonb end);
  end loop;
  update public.custom_payment_links set refunded_cents = greatest(0, refunded_cents + v_delta) where id = v_l.id returning * into v_new;
  update public.customs set updated_at = now() where id = v_l.custom_id and v_delta <> 0;
  perform private.log('custom_refund', v_l.custom_id,
    private.diff(private.payment_link_audit(v_l), private.payment_link_audit(v_new))
      || jsonb_build_object('enlace', v_l.id, 'evento', p_event_id, 'reembolsos', v_done), 'trigger');
  return jsonb_build_object('status', 'refund_seen', 'custom_id', v_l.custom_id, 'refunded_cents', v_new.refunded_cents, 'refunds', v_done,
                            'review', case when v_foreign then 'divisa' end);
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS: la tabla no se lee ni se escribe directamente.
-- -----------------------------------------------------------------------------
alter table public.custom_payment_links enable row level security;
revoke all on public.custom_payment_links from public, anon, authenticated;
alter table public.custom_refunds enable row level security;
revoke all on public.custom_refunds from public, anon, authenticated;

revoke all on function public.admin_crm_quote_company(), public.admin_crm_payment_links(uuid),
  public.admin_crm_payment_link_save(uuid, text, integer, text, text), public.admin_crm_payment_link_deactivate(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_crm_quote_company(), public.admin_crm_payment_links(uuid),
  public.admin_crm_payment_link_save(uuid, text, integer, text, text), public.admin_crm_payment_link_deactivate(uuid)
  to authenticated;
-- admin_crm_custom_move se ha vuelto a crear: mismos permisos que antes.
revoke all on function public.admin_crm_custom_move(uuid, text, text) from public, anon;
grant execute on function public.admin_crm_custom_move(uuid, text, text) to authenticated;
-- El cobro lo apunta el webhook con la clave de servicio, y nadie más.
revoke all on function public.customs_payment_from_stripe(text, text, text, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.customs_payment_from_stripe(text, text, text, integer, text, text, integer) to service_role;
revoke all on function public.customs_refund_from_stripe(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.customs_refund_from_stripe(text, text, text, jsonb) to service_role;

revoke all on function private.euros_text(integer), private.money_text(text, integer), private.custom_move(uuid, text, text, text), private.custom_due(public.customs),
  private.payment_link_row(public.custom_payment_links), private.payment_link_audit(public.custom_payment_links),
  private.custom_payment_view(uuid)
  from public, anon, authenticated;
