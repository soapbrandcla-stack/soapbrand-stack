-- =============================================================================
-- SOAPBRXND · panel · Correos a segmentos de clientes (tarea 14)
-- SOLO VISTA PREVIA: no se envía nada. Se guardan borradores de campaña
-- (asunto, cuerpo en texto plano, segmento, quién y cuándo, y el recuento de
-- personas con permiso en ese momento) y se cuenta a quién llegaría.
--   - A quién llegaría: las personas del segmento (mismas reglas que segmentsOf
--     en src/modules/crm/domain.ts; test de paridad SQL = TS) con el
--     consentimiento de comunicaciones vigente (customers.marketing_consent) y
--     sin suprimir (anonymized_at). Nunca se devuelve la lista de correos: como
--     mucho los 5 primeros, enmascarados (a•••@dominio).
--   - Los borradores no guardan correos, solo recuentos (supresión RGPD: nada
--     que borrar aquí).
--   - Escritura solo por admin_campaign_* (dueño y tienda, aal2, staff activo),
--     auditada con el antes y el después.
-- =============================================================================

create table public.campaign_drafts (
  id uuid primary key default gen_random_uuid(),
  segment text not null check (segment in ('all', 'rep', 'vip', 'cus', 'wait', 'sleep')),
  subject text not null check (char_length(subject) between 1 and 78),
  body text not null check (char_length(body) between 1 and 4000),
  audience_total integer not null check (audience_total >= 0),
  audience_consent integer not null check (audience_consent between 0 and audience_total),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index campaign_drafts_updated_idx on public.campaign_drafts (updated_at desc);

-- -----------------------------------------------------------------------------
-- Segmentos y destinatarios
-- -----------------------------------------------------------------------------
-- Segmentos de un cliente a partir de sus hechos (private.customer_facts): la
-- misma regla que segmentsOf (TS). Dormido: última compra hace más de 182 días
-- exactos (4368 h, como los milisegundos de TS; sin el cambio de hora).
create or replace function private.customer_segments(p_facts jsonb, p_now timestamptz default now())
returns text[] language sql stable set search_path = '' as $$
  select array_remove(array[
    case when (p_facts ->> 'orders_count')::int >= 2 then 'rep' end,
    case when (p_facts ->> 'spent_cents')::bigint >= 30000
           or exists (select 1 from jsonb_array_elements_text(coalesce(p_facts -> 'tags', '[]'::jsonb)) t where lower(t) = 'vip') then 'vip' end,
    case when (p_facts ->> 'customs_count')::int > 0 then 'cus' end,
    case when (p_facts ->> 'waitlist_count')::int > 0 and (p_facts ->> 'orders_count')::int = 0
           and (p_facts ->> 'customs_count')::int = 0 then 'wait' end,
    case when (p_facts ->> 'last_order_at') is not null
           and (p_facts ->> 'last_order_at')::timestamptz < p_now - interval '4368 hours' then 'sleep' end
  ], null)
$$;

-- «lucia.m@correo.es» → «l•••@correo.es» (como maskEmail en TS).
create or replace function private.mask_email(p_email text)
returns text language sql immutable set search_path = '' as $$
  select case when strpos(p_email, '@') > 1
    then left(p_email, 1) || '•••' || substring(p_email from '@[^@]*$')
    else '•••' end
$$;

-- Cuántas personas tiene el segmento, cuántas tienen permiso y una muestra
-- enmascarada de como mucho 5 de ellas (por orden de correo, collate "C").
create or replace function private.campaign_audience(p_segment text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with people as (
    select c.email, c.marketing_consent from public.customers c
    where c.anonymized_at is null
      and (p_segment = 'all' or p_segment = any (private.customer_segments(private.customer_facts(c))))
  )
  select jsonb_build_object(
    'total', (select count(*) from people),
    'consent', (select count(*) from people where marketing_consent),
    'excluded', (select count(*) from people where not marketing_consent),
    'sample', coalesce((select jsonb_agg(private.mask_email(x.email) order by x.email collate "C")
                        from (select email from people where marketing_consent order by email collate "C" limit 5) x), '[]'::jsonb))
$$;

create or replace function private.campaign_check_segment(p_segment text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_segment is null or p_segment not in ('all', 'rep', 'vip', 'cus', 'wait', 'sleep') then
    raise exception 'campaign_segment' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.admin_campaign_audience(p_segment text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform private.campaign_check_segment(p_segment);
  return private.campaign_audience(p_segment);
end;
$$;

-- -----------------------------------------------------------------------------
-- Borradores
-- -----------------------------------------------------------------------------
create or replace function private.campaign_view(p_draft public.campaign_drafts, p_body boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_draft.id, 'segment', p_draft.segment, 'subject', p_draft.subject,
    'audience_total', p_draft.audience_total, 'audience_consent', p_draft.audience_consent,
    'created_at', p_draft.created_at, 'created_by', (select s.name from public.staff s where s.user_id = p_draft.created_by),
    'updated_at', p_draft.updated_at, 'updated_by', (select s.name from public.staff s where s.user_id = p_draft.updated_by))
    || case when p_body then jsonb_build_object('body', p_draft.body) else '{}'::jsonb end
$$;

-- Lo que se audita de un borrador (antes/después).
create or replace function private.campaign_audit_view(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('segment', d.segment, 'subject', d.subject, 'body', d.body,
                            'audience_total', d.audience_total, 'audience_consent', d.audience_consent)
  from public.campaign_drafts d where d.id = p_id
$$;

create or replace function public.admin_campaigns()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return coalesce((select jsonb_agg(private.campaign_view(d, false) order by d.updated_at desc) from public.campaign_drafts d), '[]'::jsonb);
end;
$$;

create or replace function public.admin_campaign(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return (select private.campaign_view(d, true) from public.campaign_drafts d where d.id = p_id);
end;
$$;

-- Crea (p_id nulo) o cambia un borrador. Mismas reglas que readCampaign (TS):
-- texto limpio como Contenido (private.content_clean), asunto 1–78, cuerpo
-- 1–4000, sin etiquetas HTML ni entidades. El recuento se toma al guardar.
create or replace function public.admin_campaign_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_segment text := p_data ->> 'segment';
  v_subject text := coalesce(private.content_clean(p_data ->> 'subject', false), '');
  v_body text := coalesce(private.content_clean(p_data ->> 'body', true), '');
  v_html text := '<[A-Za-z/!?]|&(#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);';
  v_control text := '[\u0001-\u0008\u000b-\u001f\u007f]';
  v_aud jsonb;
  v_before jsonb;
  v_id uuid := p_id;
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform private.campaign_check_segment(v_segment);
  if v_subject ~ v_html or v_body ~ v_html or v_subject ~ v_control or v_body ~ v_control then
    raise exception 'campaign_html' using errcode = '22023';
  end if;
  if char_length(v_subject) not between 1 and 78 then
    raise exception 'campaign_subject' using errcode = '22023';
  end if;
  if char_length(v_body) not between 1 and 4000 then
    raise exception 'campaign_body' using errcode = '22023';
  end if;
  v_aud := private.campaign_audience(v_segment);

  if v_id is null then
    insert into public.campaign_drafts (segment, subject, body, audience_total, audience_consent, created_by, updated_by)
    values (v_segment, v_subject, v_body, (v_aud ->> 'total')::int, (v_aud ->> 'consent')::int, auth.uid(), auth.uid())
    returning id into v_id;
    perform private.log('campaign_create', v_id, private.diff(null, private.campaign_audit_view(v_id)));
  else
    perform 1 from public.campaign_drafts where id = v_id for update;
    if not found then
      raise exception 'unknown_campaign' using errcode = '22023';
    end if;
    v_before := private.campaign_audit_view(v_id);
    update public.campaign_drafts set segment = v_segment, subject = v_subject, body = v_body,
      audience_total = (v_aud ->> 'total')::int, audience_consent = (v_aud ->> 'consent')::int,
      updated_by = auth.uid(), updated_at = now()
    where id = v_id;
    perform private.log('campaign_save', v_id, private.diff(v_before, private.campaign_audit_view(v_id)));
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_campaign_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
begin
  perform private.require_role(array['dueno', 'tienda']);
  perform 1 from public.campaign_drafts where id = p_id for update;
  if not found then
    raise exception 'unknown_campaign' using errcode = '22023';
  end if;
  v_before := private.campaign_audit_view(p_id);
  delete from public.campaign_drafts where id = p_id;
  perform private.log('campaign_delete', p_id, private.diff(v_before, null));
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
alter table public.campaign_drafts enable row level security;
revoke all on public.campaign_drafts from public, anon, authenticated;

revoke all on function public.admin_campaign_audience(text), public.admin_campaigns(), public.admin_campaign(uuid),
  public.admin_campaign_save(uuid, jsonb), public.admin_campaign_delete(uuid)
  from public, anon;
grant execute on function public.admin_campaign_audience(text), public.admin_campaigns(), public.admin_campaign(uuid),
  public.admin_campaign_save(uuid, jsonb), public.admin_campaign_delete(uuid)
  to authenticated;

revoke all on function private.customer_segments(jsonb, timestamptz), private.mask_email(text), private.campaign_audience(text),
  private.campaign_check_segment(text), private.campaign_view(public.campaign_drafts, boolean), private.campaign_audit_view(uuid)
  from public, anon, authenticated;
