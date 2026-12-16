'use server';
/*
 * Escrituras del CRM. Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_crm_*) y nunca usa la clave de servicio.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { canMove, CONSENT_VIA, type Stage } from './domain';
import { EMAIL_RE } from '@/lib/email';
import { readCustomData, readCustomer, readItems, readNewCustom, readQuoteLines } from './forms';

const KNOWN = ['forbidden', 'custom_closed', 'reason_required', 'reopen_to_solicitud', 'quote_required', 'invalid_stage',
  'quote_locked', 'invalid_email', 'invalid_note', 'invalid_custom', 'invalid_customer', 'unknown_customer', 'unknown_custom', 'invalid_consent', 'invalid_preferences'];

/** Error de la base → código corto para la URL (?error=…). */
function code(message: string): string {
  return KNOWN.find((k) => message.includes(k)) ?? 'error';
}

async function call(fn: string, args: Record<string, unknown>, back: string): Promise<unknown> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(`${back}${back.includes('?') ? '&' : '?'}aviso=demo`);
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(`${back}${back.includes('?') ? '&' : '?'}error=${code(error.message)}`);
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
  const to = String(f.get('fase') ?? '') as Stage;
  const reason = String(f.get('motivo') ?? '').trim().slice(0, 300);
  const from = String(f.get('desde') ?? '') as Stage;
  const quote = String(f.get('presupuesto') ?? '');
  const back = String(f.get('volver') ?? '') === 'tablero' ? '/panel/customs' : `/panel/customs/${id}`;
  // Comprobación rápida con la regla compartida; la base decide igualmente.
  const pre = canMove({ stage: from, quote_cents: quote ? Number(quote) : null }, to, reason);
  if (!pre.ok) redirect(`${back}?error=${pre.error}`);
  await call('admin_crm_custom_move', { p_id: id, p_stage: to, p_reason: reason || null }, back);
  revalidatePath('/panel/customs');
  revalidatePath(`/panel/customs/${id}`);
  redirect(`${back}?aviso=fase`);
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
    data = readCustomData(f);
  }
  await call('admin_crm_custom_save', { p_id: id, p_data: data }, `/panel/customs/${id}`);
  revalidatePath('/panel/customs');
  revalidatePath(`/panel/customs/${id}`);
  redirect(`/panel/customs/${id}?aviso=guardado`);
}
