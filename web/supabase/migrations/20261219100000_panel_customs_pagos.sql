-- =============================================================================
-- SOAPBRXND · panel · Customs, bloque 3: presupuesto y enlaces de pago
--   - admin_crm_quote_company: datos de empresa (Ajustes) para el presupuesto
--     del custom, que pueden imprimir dueño y tienda. Sin NIF salvo que el
--     dueño lo active (ajuste «quote_show_tax_id»; hoy no hay interruptor en el
--     panel y no está activado).
-- Diseño: canvas Custom.dc.html (botones «Presupuesto PDF» y «Enviar enlace de pago»).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Presupuesto: datos de empresa
-- -----------------------------------------------------------------------------
create or replace function public.admin_crm_quote_company()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_company jsonb := private.company();
  v_show boolean := coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'quote_show_tax_id'), false);
begin
  perform private.require_role(array['dueno', 'tienda']);
  return jsonb_build_object(
    'legal_name', v_company ->> 'legal_name', 'address', v_company ->> 'address', 'email', v_company ->> 'email',
    'tax_id', case when v_show and v_company ->> 'tax_id' <> '' then v_company ->> 'tax_id' end,
    'show_tax_id', v_show);
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
revoke all on function public.admin_crm_quote_company() from public, anon, authenticated;
grant execute on function public.admin_crm_quote_company() to authenticated;
