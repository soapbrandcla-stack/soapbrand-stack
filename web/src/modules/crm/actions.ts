'use server';
/*
 * Escrituras del CRM. Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_crm_*) y nunca usa la clave de servicio.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import Stripe from 'stripe';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { CONSENT_VIA } from './domain';
import { errorCode } from './errors';
import { EMAIL_RE } from '@/lib/email';
import { readCustomData, readCustomer, readItems, readNewCustom, readQuoteLines } from './forms';
import { createPaymentLink, deactivatePaymentLink, LINK_URL_ERROR, type StripeLinks } from './payment-link';
import { getCustom, getPaymentLinks } from './source';

async function call(fn: string, args: Record<string, unknown>, back: string): Promise<unknown> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(`${back}${back.includes('?') ? '&' : '?'}aviso=demo`);
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(`${back}${back.includes('?') ? '&' : '?'}error=${errorCode(error.message)}`);
  }
  return data;
}

const isId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) || /^(c|cu)-[a-z]+$/.test(v);
const idOf = (f: FormData) => { const id = String(f.get('id') ?? ''); if (!isId(id)) redirect('/panel'); return id; };

// --------------------------------------------------------------------------- clientes
export async function saveCustomer(f: FormData): Promise<void> {
  const raw = String(f.get('id') ?? '');
  const id = raw ? idOf(f) : null;
  const data = readCustomer(f);
  if (!id && !EMAIL_RE.test(data.email)) redirect('/panel/clientes/nuevo?error=invalid_email');
  const back = id ? `/panel/clientes/${id}` : '/panel/clientes/nuevo';
  const saved = await call('admin_crm_customer_save', { p_id: id, p_data: data }, back);
  revalidatePath('/panel/clientes');
  redirect(`/panel/clientes/${String(saved ?? id)}?aviso=guardado`);
}

export async function addCustomerNote(f: FormData): Promise<void> {
  const id = idOf(f);
  const body = String(f.get('nota') ?? '').trim();
  if (!body) redirect(`/panel/clientes/${id}?error=invalid_note`);
  await call('admin_crm_customer_note', { p_id: id, p_body: body.slice(0, 4000) }, `/panel/clientes/${id}`);
  revalidatePath(`/panel/clientes/${id}`);
  redirect(`/panel/clientes/${id}?aviso=nota`);
}

export async function forgetCustomer(f: FormData): Promise<void> {
  const id = idOf(f);
  if (String(f.get('confirmar') ?? '') !== 'BORRAR') redirect(`/panel/clientes/${id}?error=confirmar`);
  await call('admin_crm_customer_forget', { p_id: id }, `/panel/clientes/${id}`);
  revalidatePath('/panel/clientes');
  redirect('/panel/clientes?aviso=borrado');
}

export async function withdrawConsent(f: FormData): Promise<void> {
  const id = idOf(f);
  const via = String(f.get('via') ?? '');
  if (!(CONSENT_VIA as readonly string[]).includes(via)) redirect(`/panel/clientes/${id}?error=invalid_consent`);
  await call('admin_crm_customer_consent_withdraw', { p_id: id, p_via: via }, `/panel/clientes/${id}`);
  revalidatePath(`/panel/clientes/${id}`);
  redirect(`/panel/clientes/${id}?aviso=consentimiento`);
}

// --------------------------------------------------------------------------- customs
export async function createCustom(f: FormData): Promise<void> {
  const data = readNewCustom(f);
  if (!data.title) redirect('/panel/customs/nuevo?error=invalid_custom');
  if (!data.customer_id && !EMAIL_RE.test(data.email)) redirect('/panel/customs/nuevo?error=invalid_email');
  const id = await call('admin_crm_custom_create', { p_data: data }, '/panel/customs/nuevo');
  revalidatePath('/panel/customs');
  redirect(`/panel/customs/${String(id)}?aviso=creado`);
}

export async function moveCustom(f: FormData): Promise<void> {
  const id = idOf(f);
  const to = String(f.get('fase') ?? '');
  const reason = String(f.get('motivo') ?? '').trim().slice(0, 300);
  const back = `/panel/customs/${id}`;
  // La regla (canMove en TS, admin_crm_custom_move en SQL) la aplica la base con los datos de verdad.
  await call('admin_crm_custom_move', { p_id: id, p_stage: to, p_reason: reason || null }, back);
  revalidatePath('/panel/customs');
  revalidatePath(`/panel/customs/${id}`);
  redirect(`${back}?aviso=fase`);
}

export type BoardMoveResult = { ok: true } | { ok: false; error: string };

/**
 * Mover desde el tablero (arrastre con ratón o teclado). Contesta en vez de redirigir para que la
 * tarjeta vuelva a su sitio si la base dice que no. «Perdido» no llega aquí: pide motivo en la ficha.
 */
export async function moveCustomBoard(id: string, stage: string): Promise<BoardMoveResult> {
  const me = await currentStaff();
  if (!me) return { ok: false, error: 'forbidden' };
  if (me.demo) return { ok: false, error: 'demo' };
  if (!isId(String(id))) return { ok: false, error: 'error' };
  if (stage === 'perdido') return { ok: false, error: 'reason_required' };
  const db = await supabaseUser();
  const { error } = await db.rpc('admin_crm_custom_move', { p_id: id, p_stage: String(stage).slice(0, 20), p_reason: null });
  if (error) {
    console.error('panel: admin_crm_custom_move', error.message);
    return { ok: false, error: errorCode(error.message) };
  }
  revalidatePath('/panel/customs');
  revalidatePath(`/panel/customs/${id}`);
  return { ok: true };
}

export async function addCustomNote(f: FormData): Promise<void> {
  const id = idOf(f);
  const body = String(f.get('nota') ?? '').trim();
  const kind = ['nota', 'correo', 'pago'].includes(String(f.get('tipo'))) ? String(f.get('tipo')) : 'nota';
  if (!body) redirect(`/panel/customs/${id}?error=invalid_note`);
  await call('admin_crm_custom_note', { p_id: id, p_body: body.slice(0, 8000), p_kind: kind }, `/panel/customs/${id}`);
  revalidatePath(`/panel/customs/${id}`);
  redirect(`/panel/customs/${id}?aviso=nota`);
}

export async function saveCustom(f: FormData): Promise<void> {
  const id = idOf(f);
  const part = String(f.get('parte') ?? 'datos');
  let data: Record<string, unknown>;
  if (part === 'presupuesto') {
    const q = readQuoteLines(f);
    if (!q.ok) redirect(`/panel/customs/${id}?error=linea_${q.row}`);
    data = { quote_lines: q.lines };
  } else if (part === 'piezas') {
    data = { items: readItems(f) };
  } else {
    const d = readCustomData(f);
    if (!d.ok) redirect(`/panel/customs/${id}?error=${d.error}`);
    data = d.data;
  }
  await call('admin_crm_custom_save', { p_id: id, p_data: data }, `/panel/customs/${id}`);
  revalidatePath('/panel/customs');
  revalidatePath(`/panel/customs/${id}`);
  redirect(`/panel/customs/${id}?aviso=guardado`);
}

// --------------------------------------------------------------------------- enlaces de pago (Stripe, solo modo test)
async function userRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (await supabaseUser()).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}
const stripeLinks = (key: string): StripeLinks => new Stripe(key);

async function linkWriter(back: string) {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(`${back}?aviso=demo`);
  return me;
}

function linkFailed(back: string, error: string): never {
  if (error === 'stripe_missing') redirect(`${back}?aviso=sin_stripe`);
  redirect(`${back}?error=${LINK_URL_ERROR[error] ?? errorCode(error)}`);
}

/** «Enviar enlace de pago»: crea (o reutiliza) el Payment Link de la señal o del pendiente. No manda ningún correo. */
export async function createCustomPaymentLink(f: FormData): Promise<void> {
  const id = idOf(f);
  const back = `/panel/customs/${id}`;
  const me = await linkWriter(back);
  const c = await getCustom(id);
  if (!c) redirect('/panel/customs');
  // Ficha borrada (RGPD): ni se llama a Stripe (la base tampoco lo guardaría).
  if (c.customer.anonymized) redirect(`${back}?error=unknown_customer`);
  const { links } = await getPaymentLinks(id);
  const r = await createPaymentLink(c, { role: me.role, key: process.env.STRIPE_SECRET_KEY, stripe: stripeLinks, rpc: userRpc, links });
  if (!r.ok) linkFailed(back, r.error);
  revalidatePath(back);
  const aviso = r.reused ? 'enlace_existente' : r.retireFailed ? 'enlace_creado_sin_retirar' : r.retired ? 'enlace_creado_retirados' : 'enlace_creado';
  redirect(`${back}?aviso=${aviso}`);
}

/** Desactivar un enlace vigente (en Stripe y en el encargo). */
export async function deactivateCustomPaymentLink(f: FormData): Promise<void> {
  const id = idOf(f);
  const back = `/panel/customs/${id}`;
  const me = await linkWriter(back);
  const linkId = String(f.get('enlace') ?? '');
  const link = (await getPaymentLinks(id)).links.find((l) => l.id === linkId);
  if (!link) redirect(`${back}?error=unknown_link`);
  const r = await deactivatePaymentLink(link, { role: me.role, key: process.env.STRIPE_SECRET_KEY, stripe: stripeLinks, rpc: userRpc });
  if (!r.ok) linkFailed(back, r.error);
  revalidatePath(back);
  redirect(`${back}?aviso=enlace_desactivado`);
}
