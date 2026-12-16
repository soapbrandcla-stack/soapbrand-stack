'use server';
/*
 * Escrituras de pedidos. Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_order*) y nunca usa la clave de servicio. En
 * modo demo no se guarda nada.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import Stripe from 'stripe';
import { errorCode } from '@/modules/crm/errors';
import { currentStaff, type Staff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { canRefund, canWriteOrders, parseOrderNumber } from './domain';
import { executeRefund } from './refund';
import { getOrder } from './source';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEMO_ID = /^o-\d+$/;
const join = (back: string, q: string) => `${back}${back.includes('?') ? '&' : '?'}${q}`;

async function writer(back: string, need: (s: Staff) => boolean = (s) => canWriteOrders(s.role)): Promise<Staff> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, 'aviso=demo'));
  if (!need(me)) redirect(join(back, 'error=forbidden'));
  return me;
}

async function call(fn: string, args: Record<string, unknown>, back: string): Promise<unknown> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    const which = /^\d+$/.test(error.details ?? '') ? `&pedido=${error.details}` : '';
    redirect(join(back, `error=${errorCode(error.message)}${which}`));
  }
  return data;
}

/** Ficha a la que volver: /panel/pedidos/<nº>. */
function target(f: FormData): { id: string; back: string; number: number } {
  const id = String(f.get('id') ?? '');
  const number = parseOrderNumber(String(f.get('numero') ?? ''));
  if (!(UUID.test(id) || DEMO_ID.test(id)) || !number) redirect('/panel/pedidos');
  return { id, number, back: `/panel/pedidos/${number}` };
}

function done(back: string, aviso: string): never {
  revalidatePath('/panel/pedidos');
  revalidatePath(back);
  redirect(join(back, `aviso=${aviso}`));
}

export async function moveOrder(f: FormData): Promise<void> {
  const { id, back } = target(f);
  await writer(back);
  // La regla (canMoveOrder en TS, admin_order_set_status en SQL) la aplica la base con los datos de verdad.
  await call('admin_order_set_status', { p_id: id, p_status: String(f.get('estado') ?? '') }, back);
  done(back, 'estado');
}

export async function saveTracking(f: FormData): Promise<void> {
  const { id, back } = target(f);
  await writer(back);
  const tracking = String(f.get('seguimiento') ?? '').trim().slice(0, 60);
  const carrier = String(f.get('transportista') ?? '').trim().slice(0, 40);
  if (!tracking) redirect(join(back, 'error=invalid_tracking'));
  await call('admin_order_tracking', { p_id: id, p_tracking: tracking, p_carrier: carrier || null }, back);
  if (f.get('enviar') === '1') {
    await call('admin_order_set_status', { p_id: id, p_status: 'shipped' }, back);
    done(back, 'enviado');
  }
  done(back, 'seguimiento');
}

export async function saveOrderNote(f: FormData): Promise<void> {
  const { id, back } = target(f);
  await writer(back);
  await call('admin_order_note', { p_id: id, p_note: String(f.get('nota') ?? '').slice(0, 2000) }, back);
  done(back, 'nota');
}

export async function requestRefund(f: FormData): Promise<void> {
  const { id, back } = target(f);
  await writer(back);
  await call('admin_order_refund_request', { p_id: id, p_reason: String(f.get('motivo') ?? '').trim().slice(0, 300) || null }, back);
  done(back, 'reembolso_pedido');
}

/** Reembolso por Stripe (solo dueño, solo clave sk_test_): Stripe primero y, si va bien, se apunta en la base. */
export async function refundOrder(f: FormData): Promise<void> {
  const { number, back } = target(f);
  const me = await writer(back, (s) => canRefund(s.role));
  const order = await getOrder(number);
  if (!order) redirect('/panel/pedidos');
  // El importe que se enseñó y se confirmó: si entretanto ha cambiado (p. ej. un parcial por el webhook), no se devuelve nada.
  const expected = Number(f.get('importe'));
  const r = await executeRefund(order, {
    expectedCents: Number.isSafeInteger(expected) ? expected : -1,
    role: me.role,
    key: process.env.STRIPE_SECRET_KEY,
    stripe: (key) => new Stripe(key),
    rpc: async (fn, args) => {
      const { data, error } = await (await supabaseUser()).rpc(fn, args);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  done(back, r.pending ? 'reembolso_en_curso' : 'reembolsado');
}

/** «Marcar como enviados» (selección múltiple): todos con nº de seguimiento o ninguno. */
export async function markShipped(f: FormData): Promise<void> {
  const tab = String(f.get('estado') ?? 'todos').replace(/[^a-z_-]/g, '');
  const q = String(f.get('q') ?? '').slice(0, 120);
  const back = `/panel/pedidos?estado=${encodeURIComponent(tab)}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  await writer(back);
  const ids = f.getAll('ids').map(String).filter((x) => UUID.test(x));
  if (!ids.length) redirect(join(back, 'error=invalid_selection'));
  // La base devuelve cuántos han cambiado de verdad (sin repetidos ni los que ya estaban enviados).
  const n = Number(await call('admin_orders_mark_shipped', { p_ids: ids.slice(0, 100) }, back)) || 0;
  revalidatePath('/panel/pedidos');
  redirect(join(back, `aviso=enviados&n=${n}`));
}
