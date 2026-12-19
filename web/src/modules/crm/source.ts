/*
 * Lecturas del CRM: Supabase (con la sesión del usuario y las funciones
 * admin_crm_*) o, en modo demo, los datos de ejemplo del diseño.
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { demoCustom, demoCustomer, demoCustomers, demoCustoms, demoPaymentLinks } from './demo';
import { paymentDue, type PaymentDue, type PaymentKind, type PaymentLinkRow } from './payment-link';
import type { CustomDetail, CustomerDetail, CustomerFacts, CustomSummary } from './domain';
import { audienceOf, type Audience, type CampaignDraft, type CampaignSegment } from './campaign';
import { EMPTY_COMPANY, type Company } from '@/modules/settings/domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

// Una sola consulta por petición aunque la pidan el layout y la página (React.cache).
export const listCustomers = cache(async (): Promise<CustomerFacts[]> =>
  isDemo() ? demoCustomers() : rpc<CustomerFacts[]>('admin_crm_customers'));

export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  if (isDemo()) return demoCustomer(id);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return rpc<CustomerDetail | null>('admin_crm_customer', { p_id: id });
}

export const listCustoms = cache(async (): Promise<CustomSummary[]> =>
  isDemo() ? demoCustoms() : rpc<CustomSummary[]>('admin_crm_customs'));

export async function getCustom(id: string): Promise<CustomDetail | null> {
  if (isDemo()) return demoCustom(id);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return rpc<CustomDetail | null>('admin_crm_custom', { p_id: id });
}

/** Datos de empresa para el presupuesto (Ajustes). Sin NIF salvo que el dueño lo active; en demo, vacíos (TODO-MATERIAL). */
export async function getQuoteCompany(): Promise<{ company: Company; showTaxId: boolean }> {
  if (isDemo()) return { company: EMPTY_COMPANY, showTaxId: false };
  const r = await rpc<{ legal_name: string; address: string; email: string; tax_id: string | null; show_tax_id: boolean }>('admin_crm_quote_company');
  return { company: { legalName: r.legal_name, address: r.address, email: r.email, taxId: r.tax_id ?? '' }, showTaxId: r.show_tax_id };
}

/** Enlaces de pago del custom y lo que toca cobrar ahora (señal o pendiente). */
export async function getPaymentLinks(id: string): Promise<{ due: PaymentDue | null; links: PaymentLinkRow[] }> {
  if (isDemo()) {
    const c = demoCustom(id);
    return { due: c ? paymentDue(c) : null, links: demoPaymentLinks(id) };
  }
  if (!/^[0-9a-f-]{36}$/.test(id)) return { due: null, links: [] };
  const r = await rpc<{ due: { kind: PaymentKind; amount_cents: number } | null; links: PaymentLinkRow[] } | null>('admin_crm_payment_links', { p_id: id });
  if (!r) return { due: null, links: [] };
  return { due: r.due ? { kind: r.due.kind, amountCents: r.due.amount_cents } : null, links: r.links };
}

// --------------------------------------------------------------------------- correos a segmentos (solo vista previa)
/** A quién llegaría: recuentos y como mucho 5 correos enmascarados (nunca la lista). En demo, con los clientes de ejemplo. */
export async function getAudience(segment: CampaignSegment): Promise<Audience> {
  if (isDemo()) return audienceOf(demoCustomers(), segment);
  return rpc<Audience>('admin_campaign_audience', { p_segment: segment });
}

/** Borradores guardados (sin cuerpo). En demo no hay ninguno: nada se guarda. */
export async function listCampaigns(): Promise<CampaignDraft[]> {
  if (isDemo()) return [];
  return rpc<CampaignDraft[]>('admin_campaigns');
}

export async function getCampaign(id: string): Promise<CampaignDraft | null> {
  if (isDemo() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  return rpc<CampaignDraft | null>('admin_campaign', { p_id: id });
}
