/*
 * Un reembolso «pending» que luego falla (PayPal) no puede resucitar: Stripe repite
 * la respuesta guardada para la misma clave de idempotencia (24 h), así que tras un
 * fallo el siguiente intento usa una clave nueva y la base se niega a reabrir un
 * re_… que ya falló.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { OrderDetail } from '@/modules/orders/domain';
import { executeRefund, type StripeLike } from '@/modules/orders/refund';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string;
let order: { id: string; number: number; total: number };

beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_1']);
  await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_1', 'cs_1', o.total_cents, 'pi_1']);
  order = { id: o.order_id, number: o.number, total: o.total_cents };
});

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const keys = Object.keys(args);
  const casts: Record<string, string> = { p_id: '::uuid', p_amount_cents: '::int', p_number: '::bigint' };
  const rows = await asUser<{ r: unknown }>(db, owner, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${casts[k] ?? ''}`).join(', ')}) as r`, Object.values(args));
  return rows[0]!.r;
};
const load = async () => (await rpc('admin_order', { p_number: order.number })) as OrderDetail;
const webhook = async (evt: string, type: string, id: string, status: string) =>
  (await as<{ r: { refunds: { result: string }[] } }>(db, 'service_role', 'select public.orders_refund_from_stripe($1, $2, $3, $4::jsonb) as r',
    [evt, type, 'pi_1', JSON.stringify([{ id, amount: order.total, status }])]))[0]!.r;

/** Stripe de mentira: misma clave → misma respuesta guardada, como el de verdad. */
function stripeByKey(status: string) {
  const keys: string[] = [];
  const seen = new Map<string, { id: string; amount: number; status: string }>();
  const client: StripeLike = {
    refunds: {
      async create(params, { idempotencyKey }) {
        keys.push(idempotencyKey);
        if (!seen.has(idempotencyKey)) seen.set(idempotencyKey, { id: `re_p${seen.size + 1}`, amount: params.amount, status });
        return seen.get(idempotencyKey)!;
      },
    },
  };
  return { keys, factory: () => client };
}
const deps = (s: { factory: () => StripeLike }, o: OrderDetail) =>
  ({ role: 'dueno' as const, key: 'sk_test_1', stripe: s.factory, rpc, log: () => {}, expectedCents: o.paid_amount_cents! - o.refunded_cents });

describe('reembolso pendiente que falla y se reintenta', () => {
  it('tras refund.failed, «Reembolsar» vuelve a estar disponible y el reintento usa otra clave y otro re_…', async () => {
    const s = stripeByKey('pending');
    let o = await load();
    expect(await executeRefund(o, deps(s, o))).toMatchObject({ ok: true, pending: true, refundId: 're_p1' });
    await webhook('evt_f1', 'refund.failed', 're_p1', 'failed');
    o = await load();
    expect(o.refund_pending_id).toBeNull(); // el botón (canRefundNow) reaparece
    expect(o).toMatchObject({ status: 'paid', refunded_cents: 0, refund_failures: 1 });

    expect(await executeRefund(o, deps(s, o))).toMatchObject({ ok: true, pending: true, refundId: 're_p2' });
    expect(new Set(s.keys).size).toBe(2);
    expect((await load()).refund_pending_id).toBe('re_p2');

    // y un segundo fallo vuelve a dar una clave nueva
    await webhook('evt_f2', 'refund.failed', 're_p2', 'failed');
    o = await load();
    expect(o).toMatchObject({ refund_pending_id: null, refund_failures: 2 });
    expect(await executeRefund(o, deps(s, o))).toMatchObject({ ok: true, pending: true, refundId: 're_p3' });
    expect(new Set(s.keys).size).toBe(3);
  });

  it('un fallo síncrono («failed» al crear) tampoco repite clave', async () => {
    const s = stripeByKey('failed');
    let o = await load();
    expect(await executeRefund(o, deps(s, o))).toEqual({ ok: false, error: 'stripe_error' });
    o = await load();
    expect(o.refund_failures).toBe(1);
    expect(await executeRefund(o, deps(s, o))).toEqual({ ok: false, error: 'stripe_error' });
    expect(new Set(s.keys).size).toBe(2);
  });

  it('la base no reabre un re_… que ya falló: lo avisa y no lo deja en curso', async () => {
    const s = stripeByKey('pending');
    const o = await load();
    await executeRefund(o, deps(s, o));
    await webhook('evt_f1', 'refund.failed', 're_p1', 'failed');
    const r = await rpc('admin_order_refund_record', { p_id: order.id, p_amount_cents: order.total, p_refund_id: 're_p1', p_status: 'pending' });
    expect(r).toMatchObject({ status: 'already_failed' });
    expect((await load()).refund_pending_id).toBeNull();
    // tampoco por el webhook (refund.updated con «pending» tardío)
    expect((await webhook('evt_u1', 'refund.updated', 're_p1', 'pending')).refunds[0]!.result).toBe('already_failed');
    expect((await load()).refund_pending_id).toBeNull();
  });

  it('si Stripe repite igualmente un re_… fallido, la acción pide reintentar y no deja nada en curso', async () => {
    let calls = 0;
    const stale = { factory: () => ({ refunds: { async create(p: { amount: number }) { calls++; return { id: 're_p1', amount: p.amount, status: 'pending' }; } } }) as StripeLike };
    const o = await load();
    await executeRefund(o, deps(stale, o));
    await webhook('evt_f1', 'refund.failed', 're_p1', 'failed');
    const o2 = await load();
    expect(await executeRefund(o2, deps(stale, o2))).toEqual({ ok: false, error: 'refund_retry' });
    expect(calls).toBe(2);
    expect((await load()).refund_pending_id).toBeNull();
  });
});
