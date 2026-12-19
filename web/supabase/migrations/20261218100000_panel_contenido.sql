-- =============================================================================
-- SOAPBRXND · panel · Contenido web (13)
--   - site_texts: los textos de la tienda que se cambian desde el panel. Clave
--     CERRADA «sección.campo» (la lista de private.content_spec, la misma que
--     src/modules/content/domain.ts), texto publicado, borrador, y quién y cuándo
--     de cada uno. Sin fila o sin publicar, la tienda pinta el texto del código.
--   - admin_content / admin_content_history: leer (dueño y tienda, aal2).
--   - admin_content_save: guarda el BORRADOR de un campo.
--   - admin_content_save_section: guarda de una vez (todo o nada) los campos
--     cambiados de una sección, comprueba que nadie los cambió mientras se
--     editaban y, si se pide, publica la sección en la misma transacción
--     («Publicar cambios» del panel guarda lo escrito y publica).
--   - admin_content_publish: publica todos los borradores de UNA sección.
--   - admin_content_revert: «Volver a esta versión» (crea un borrador).
--     Cada escritura deja en private.audit la clave, el antes y el después (el
--     texto entero: no son datos personales y el historial los enseña).
--   - site_texts_published: lo único que lee la tienda (ver permisos al final).
-- Reglas (repetidas de domain.ts): solo texto plano (sin etiquetas ni entidades
-- HTML ni caracteres de control), recorte de espacios, límite por campo y no
-- vacío si es obligatorio. El eslogan del neón (un SVG) y los legales (revisión
-- de gestoría) NO están en la lista: no se editan desde aquí.
-- Roles (spec general): contenido es del dueño y de la tienda; el taller, no.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Lista cerrada de campos
-- -----------------------------------------------------------------------------
create or replace function private.content_spec()
returns table (ord integer, key text, section text, max_len integer, required boolean, multiline boolean)
language sql immutable set search_path = '' as $$
  values
    (1, 'portada.entrada', 'portada', 140, false, false),
    (2, 'portada.boton', 'portada', 40, true, false),
    (3, 'colecciones.organic-fusion', 'colecciones', 300, false, false),
    (4, 'colecciones.sweet-temptation', 'colecciones', 300, false, false),
    (5, 'bio.quienes', 'bio', 1500, false, true),
    (6, 'grafico.intro', 'grafico', 300, false, false),
    (7, 'archivo.intro', 'archivo', 300, false, false),
    (8, 'customs.llamada', 'customs', 400, false, false),
    (9, 'customs.enviado', 'customs', 200, true, false),
    (10, 'micro.bolsa-vacia', 'micro', 160, true, false),
    (11, 'micro.404', 'micro', 160, true, false),
    (12, 'micro.pago', 'micro', 240, true, false)
$$;

create or replace function private.content_known(p_key text)
returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from private.content_spec() s where s.key = p_key)
$$;

-- -----------------------------------------------------------------------------
-- Textos
-- -----------------------------------------------------------------------------
create table public.site_texts (
  key text primary key constraint site_texts_key_known check (private.content_known(key)),
  id uuid not null unique default gen_random_uuid(),
  published text check (char_length(published) <= 1500),
  draft text check (char_length(draft) <= 1500),
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  draft_at timestamptz,
  draft_by uuid references auth.users (id) on delete set null
);

-- -----------------------------------------------------------------------------
-- Reglas
-- -----------------------------------------------------------------------------
-- Recorte de espacios, en el mismo orden que cleanText (domain.ts). En una
-- línea, la clase de espacios va escrita letra a letra (SPACE_CLASS en
-- domain.ts, igual que \s de JavaScript): el \s de Postgres depende de la
-- configuración regional y en C no incluye, por ejemplo, el espacio duro U+00A0.
create or replace function private.content_clean(p_value text, p_multiline boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v text := replace(replace(p_value, E'\r\n', E'\n'), E'\r', E'\n');
begin
  if v is null then
    return null;
  end if;
  if not p_multiline then
    return btrim(regexp_replace(v, '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g'));
  end if;
  v := regexp_replace(v, '[ \t\f\v\u00a0]+', ' ', 'g');
  v := regexp_replace(v, ' *\n *', E'\n', 'g');
  v := regexp_replace(v, '\n{3,}', E'\n\n', 'g');
  return btrim(v, E' \n');
end;
$$;

-- Texto ya limpio y válido para la clave, o corta con el código del error.
create or replace function private.content_check(p_key text, p_value text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  s record;
  v text;
begin
  select * into s from private.content_spec() c where c.key = p_key;
  if not found then
    raise exception 'unknown_content' using errcode = '22023';
  end if;
  v := coalesce(private.content_clean(p_value, s.multiline), '');
  -- Etiquetas (<b>, </p>, <!--, <?xml) y entidades (&amp; &#60; &#x3c;); un «<» o un «&» sueltos valen.
  if v ~ '<[A-Za-z/!?]|&(#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);' or v ~ '[\u0001-\u0008\u000b-\u001f\u007f]' then
    raise exception 'content_html' using errcode = '22023';
  end if;
  if char_length(v) > s.max_len then
    raise exception 'content_too_long' using errcode = '22023';
  end if;
  if s.required and v = '' then
    raise exception 'content_required' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
-- Lo que ve el panel de un texto: quién, por su nombre del equipo (nunca el id).
create or replace function private.content_row(p_t public.site_texts)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'key', p_t.key, 'published', p_t.published, 'draft', p_t.draft,
    'published_at', p_t.published_at, 'published_by', (select s.name from public.staff s where s.user_id = p_t.published_by),
    'draft_at', p_t.draft_at, 'draft_by', (select s.name from public.staff s where s.user_id = p_t.draft_by))
$$;

-- Guarda el borrador de un campo (ya comprobado el rol). Igual al publicado: sin
-- borrador. Igual al borrador que ya había: no hace nada (ni deja rastro).
-- En el registro: antes = lo que había (el borrador o, si no, lo publicado;
-- nulo = el texto del código), después = el texto guardado.
create or replace function private.content_set_draft(p_key text, p_value text, p_action text, p_extra jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_value text := private.content_check(p_key, p_value);
  v_old public.site_texts;
  v_t public.site_texts;
  v_draft text;
begin
  insert into public.site_texts (key) values (p_key) on conflict (key) do nothing;
  select * into v_old from public.site_texts t where t.key = p_key for update;
  v_draft := case when v_value is not distinct from v_old.published then null else v_value end;
  if v_draft is not distinct from v_old.draft then
    return private.content_row(v_old);
  end if;
  update public.site_texts
  set draft = v_draft, draft_at = case when v_draft is null then null else now() end, draft_by = case when v_draft is null then null else auth.uid() end
  where key = p_key
  returning * into v_t;
  perform private.log(p_action, v_t.id,
    jsonb_build_object('clave', p_key, 'antes', coalesce(v_old.draft, v_old.published), 'despues', v_value) || coalesce(p_extra, '{}'::jsonb));
  return private.content_row(v_t);
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecturas (dueño y tienda)
-- -----------------------------------------------------------------------------
create or replace function public.admin_content()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return coalesce((select jsonb_agg(private.content_row(t) order by t.key) from public.site_texts t), '[]'::jsonb);
end;
$$;

-- Historial de una sección desde el registro: quién, cuándo, antes y después. Los 100 últimos.
create or replace function public.admin_content_history(p_section text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_section = 'legal' then
    return '[]'::jsonb;
  end if;
  if not exists (select 1 from private.content_spec() s where s.section = p_section) then
    raise exception 'unknown_content' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', h.id, 'at', h.at, 'who', h.who, 'action', h.action, 'key', h.key, 'before', h.before, 'after', h.after)
                     order by h.id desc)
    from (
      select a.id, a.at, s.name as who, a.action, a.detail ->> 'clave' as key, a.detail ->> 'antes' as before, a.detail ->> 'despues' as after
      from private.audit a
      left join public.staff s on s.user_id = a.user_id
      where a.action in ('content_draft', 'content_publish', 'content_revert')
        and a.detail ->> 'clave' in (select c.key from private.content_spec() c where c.section = p_section)
      order by a.id desc
      limit 100
    ) h), '[]'::jsonb);
end;
$$;

-- El registro es de todos los módulos y crece: índice solo para las entradas de
-- contenido, por clave y de la última a la primera (historial y vuelta a versión).
create index audit_content_idx on private.audit ((detail ->> 'clave'), id desc)
  where action in ('content_draft', 'content_publish', 'content_revert');

-- -----------------------------------------------------------------------------
-- Escrituras (dueño y tienda, auditadas)
-- -----------------------------------------------------------------------------
create or replace function public.admin_content_save(p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['dueno', 'tienda']);
  return private.content_set_draft(p_key, p_value, 'content_draft');
end;
$$;

-- Publica todos los borradores de la sección (y solo de esa), ya comprobado el
-- rol y la sección. Cada borrador se vuelve a comprobar. Devuelve cuántos.
create or replace function private.content_publish_section(p_section text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_t public.site_texts;
  v_value text;
  v_n integer := 0;
begin
  for v_t in
    select t.* from public.site_texts t
    where t.draft is not null and t.key in (select c.key from private.content_spec() c where c.section = p_section)
    order by t.key
    for update
  loop
    v_value := private.content_check(v_t.key, v_t.draft);
    update public.site_texts
    set published = v_value, published_at = now(), published_by = auth.uid(), draft = null, draft_at = null, draft_by = null
    where key = v_t.key;
    perform private.log('content_publish', v_t.id, jsonb_build_object('clave', v_t.key, 'antes', v_t.published, 'despues', v_value));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Publica de una vez todos los borradores de la sección (y solo de esa).
-- Devuelve cuántos textos se han publicado.
create or replace function public.admin_content_publish(p_section text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_section is null or not exists (select 1 from private.content_spec() s where s.section = p_section) then
    raise exception 'unknown_content' using errcode = '22023';
  end if;
  v_n := private.content_publish_section(p_section);
  if v_n = 0 then
    raise exception 'nothing_to_publish' using errcode = '22023';
  end if;
  return v_n;
end;
$$;

-- El formulario de una sección: guarda como borrador los campos cambiados, todo
-- o nada (una función = una transacción), y con p_publish publica después la
-- sección entera. p_items = [{"key", "value", "expected"}]: «expected» es lo que
-- había guardado (borrador o, si no, publicado; null = nada, el texto del
-- código) cuando se abrió la caja. Si ya no coincide, alguien lo cambió
-- mientras se editaba: content_conflict y no se guarda nada (sin «expected»,
-- no se comprueba). Devuelve {"saved": n, "published": m}; con p_publish y
-- nada guardado ni publicado, nothing_to_publish.
create or replace function public.admin_content_save_section(p_section text, p_items jsonb, p_publish boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_key text;
  v_old public.site_texts;
  v_seen text[] := '{}';
  v_saved integer := 0;
  v_published integer := 0;
begin
  perform private.require_role(array['dueno', 'tienda']);
  if p_section is null or not exists (select 1 from private.content_spec() s where s.section = p_section)
     or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'unknown_content' using errcode = '22023';
  end if;
  for v_item in select e from jsonb_array_elements(p_items) e loop
    v_key := case when jsonb_typeof(v_item) = 'object' then v_item ->> 'key' end;
    if v_key is null or v_key = any (v_seen)
       or not exists (select 1 from private.content_spec() s where s.key = v_key and s.section = p_section)
       or jsonb_typeof(v_item -> 'value') is distinct from 'string' then
      raise exception 'unknown_content' using errcode = '22023';
    end if;
    v_seen := v_seen || v_key;
    if v_item ? 'expected' then
      select * into v_old from public.site_texts t where t.key = v_key for update;
      if coalesce(v_old.draft, v_old.published) is distinct from (v_item ->> 'expected') then
        raise exception 'content_conflict' using errcode = '22023';
      end if;
    end if;
    perform private.content_set_draft(v_key, v_item ->> 'value', 'content_draft');
    v_saved := v_saved + 1;
  end loop;
  if p_publish then
    v_published := private.content_publish_section(p_section);
    if v_saved = 0 and v_published = 0 then
      raise exception 'nothing_to_publish' using errcode = '22023';
    end if;
  end if;
  return jsonb_build_object('saved', v_saved, 'published', v_published);
end;
$$;

-- «Volver a esta versión»: el texto que quedó tras aquel cambio pasa a ser el
-- borrador del campo. La web no cambia hasta publicar.
create or replace function public.admin_content_revert(p_entry bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_value text;
begin
  perform private.require_role(array['dueno', 'tienda']);
  select a.detail ->> 'clave', a.detail ->> 'despues' into v_key, v_value
  from private.audit a
  where a.id = p_entry and a.action in ('content_draft', 'content_publish', 'content_revert');
  if v_key is null or v_value is null or not private.content_known(v_key) then
    raise exception 'unknown_version' using errcode = '22023';
  end if;
  return private.content_set_draft(v_key, v_value, 'content_revert', jsonb_build_object('version', p_entry));
end;
$$;

-- -----------------------------------------------------------------------------
-- Lectura de la tienda: solo clave → texto publicado. Sin ids, sin quién ni
-- cuándo, sin borradores: lo mismo que ya sale en la web, que es público.
-- -----------------------------------------------------------------------------
create or replace function public.site_texts_published()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.key, t.published), '{}'::jsonb)
  from public.site_texts t
  where t.published is not null and private.content_known(t.key)
$$;

-- -----------------------------------------------------------------------------
-- Permisos y RLS: la tabla no se lee ni se escribe directamente; solo por funciones.
-- -----------------------------------------------------------------------------
alter table public.site_texts enable row level security;
revoke all on public.site_texts from public, anon, authenticated;

revoke all on function public.admin_content(), public.admin_content_history(text), public.admin_content_save(text, text),
  public.admin_content_publish(text), public.admin_content_save_section(text, jsonb, boolean), public.admin_content_revert(bigint),
  public.site_texts_published()
  from public, anon, authenticated;
grant execute on function public.admin_content(), public.admin_content_history(text), public.admin_content_save(text, text),
  public.admin_content_publish(text), public.admin_content_save_section(text, jsonb, boolean), public.admin_content_revert(bigint)
  to authenticated;
-- La tienda lee en el servidor con la clave pública (rol anon), como el catálogo
-- (src/modules/catalog/supabase-source.ts). Basta con eso: lo que devuelve ya es
-- público (está en la web) y no lleva datos personales. Así la tienda no
-- necesita la clave de servicio para pintar textos. Solo anon (mínimo privilegio):
-- ni authenticated ni service_role, que no la usan.
revoke all on function public.site_texts_published() from service_role;
grant execute on function public.site_texts_published() to anon;

-- private.content_known la usa la restricción de la tabla (se evalúa con los
-- permisos de quien escribe: siempre funciones security definer).
revoke all on function private.content_spec(), private.content_known(text), private.content_clean(text, boolean),
  private.content_check(text, text), private.content_row(public.site_texts), private.content_set_draft(text, text, text, jsonb),
  private.content_publish_section(text)
  from public, anon, authenticated;
