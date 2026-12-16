/*
 * Acción «Reembolsar» con Stripe simulado (sin red) y la base de verdad (PGlite):
 * clave live → error; Stripe falla → no se apunta nada; éxito → se apunta una
 * sola vez aunque se repita, también si apuntarlo falló la primera vez.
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

/** Stripe de mentira: misma clave de idempotencia → mismo reembolso, como el de verdad. */
function fakeStripe(fail = false, status = 'succeeded') {
  const calls: { params: unknown; key: string }[] = [];
  const seen = new Map<string, { id: string; amount: number; status: string }>();
  const client: StripeLike = {
    refunds: {
      async create(params, { idempotencyKey }) {
        calls.push({ params, key: idempotencyKey });
        if (fail) throw Object.assign(new Error('Your card was declined'), { type: 'StripeCardError', code: 'charge_already_refunded' });
        if (!seen.has(idempotencyKey)) seen.set(idempotencyKey, { id: `re_${seen.size + 1}`, amount: params.amount, status });
        return seen.get(idempotencyKey)!;
      },
    },
  };
  return { calls, factory: (key: string) => { if (!key.startsWith('sk_test_')) throw new Error('clave live usada'); return client; } };
}

const refunds = async () => (await db.query('select * from public.order_refunds')).rows.length;
const quiet = () => {};

describe('reembolsar desde el panel', () => {
  it('con una clave live (o sin clave) no se llama a Stripe', async () => {
    const s = fakeStripe();
    for (const key of ['sk_live_123', undefined, 'rk_test_1']) {
      expect(await executeRefund(await load(), { role: 'dueno', key, stripe: s.factory, rpc, log: quiet })).toEqual({ ok: false, error: 'stripe_live' });
    }
    expect(s.calls).toHaveLength(0);
  });

  it('solo el dueño', async () => {
    const s = fakeStripe();
    expect(await executeRefund(await load(), { role: 'tienda', key: 'sk_test_1', stripe: s.factory, rpc, log: quiet })).toEqual({ ok: false, error: 'forbidden' });
    expect(s.calls).toHaveLength(0);
  });

  it('si Stripe falla no se apunta nada (y no se imprime la clave)', async () => {
    const s = fakeStripe(true);
    const logs: string[] = [];
    expect(await executeRefund(await load(), { role: 'dueno', key: 'sk_test_SECRETO', stripe: s.factory, rpc, log: (m) => logs.push(m) })).toEqual({ ok: false, error: 'stripe_error' });
    expect(await refunds()).toBe(0);
    expect((await load()).status).toBe('paid');
    expect(logs.join(' ')).not.toContain('sk_test_SECRETO');
  });

  it('éxito: devuelve todo, se apunta una vez aunque se repita', async () => {
    const s = fakeStripe();
    const deps = { role: 'dueno' as const, key: 'sk_test_1', stripe: s.factory, rpc, log: quiet };
    expect(await executeRefund(await load(), deps)).toEqual({ ok: true, pending: false, refundId: 're_1', amountCents: order.total });
    expect(s.calls[0]).toEqual({ params: { payment_intent: 'pi_1', amount: order.total }, key: `refund-${order.id}-${order.total}-1` });
    expect(await executeRefund(await load(), deps)).toEqual({ ok: false, error: 'not_refundable' });
    expect(s.calls).toHaveLength(1);
    expect(await refunds()).toBe(1);
    expect((await load())).toMatchObject({ status: 'refunded', refunded_cents: order.total });
  });

  it('si apuntarlo falla, el reintento usa la misma clave y lo apunta una sola vez', async () => {
    const s = fakeStripe();
    let broken = true;
    const flaky = async (fn: string, args: Record<string, unknown>) => { if (broken) { broken = false; throw new Error('red caída'); } return rpc(fn, args); };
    const deps = { role: 'dueno' as const, key: 'sk_test_1', stripe: s.factory, rpc: flaky, log: quiet };
    expect(await executeRefund(await load(), deps)).toEqual({ ok: false, error: 'record_error' });
    expect(await refunds()).toBe(0);
    expect(await executeRefund(await load(), deps)).toMatchObject({ ok: true, refundId: 're_1' });
    expect(new Set(s.calls.map((c) => c.key)).size).toBe(1);
    expect(await refunds()).toBe(1);
  });

  it('«pending» o «requires_action» (PayPal): no se da por hecho; queda «en curso» y no se vuelve a pedir', async () => {
    for (const status of ['pending', 'requires_action']) {
      db = await freshDb();
      owner = await addStaff(db, 'dueno', 'Albert');
      const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
      await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_1']);
      await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_1', 'cs_1', o.total_cents, 'pi_1']);
      order = { id: o.order_id, number: o.number, total: o.total_cents };
      const s = fakeStripe(false, status);
      const deps = { role: 'dueno' as const, key: 'sk_test_1', stripe: s.factory, rpc, log: quiet };
      expect(await executeRefund(await load(), deps)).toEqual({ ok: true, pending: true, refundId: 're_1', amountCents: order.total });
      expect(await refunds()).toBe(0);
      expect(await load()).toMatchObject({ status: 'paid', refunded_cents: 0, refund_pending_id: 're_1' });
      expect(await executeRefund(await load(), deps)).toEqual({ ok: false, error: 'refund_pending' });
      expect(s.calls).toHaveLength(1);
    }
  });

  it('«failed» o «canceled»: no se apunta, el pedido sigue igual y queda para revisar', async () => {
    const s = fakeStripe(false, 'failed');
    expect(await executeRefund(await load(), { role: 'dueno', key: 'sk_test_1', stripe: s.factory, rpc, log: quiet })).toEqual({ ok: false, error: 'stripe_error' });
    expect(await refunds()).toBe(0);
    const o = await load();
    expect(o).toMatchObject({ status: 'paid', refunded_cents: 0, refund_pending_id: null });
    expect(o.events.map((e) => e.kind)).toEqual(['revisar']);
  });

  it('si el importe que se confirmó ya no es el que queda, no se llama a Stripe', async () => {
    const s = fakeStripe();
    expect(await executeRefund(await load(), { role: 'dueno', key: 'sk_test_1', stripe: s.factory, rpc, log: quiet, expectedCents: order.total - 1 }))
      .toEqual({ ok: false, error: 'amount_changed' });
    expect(s.calls).toHaveLength(0);
    expect(await executeRefund(await load(), { role: 'dueno', key: 'sk_test_1', stripe: s.factory, rpc, log: quiet, expectedCents: order.total }))
      .toMatchObject({ ok: true });
  });

  it('sin payment_intent no hay nada que devolver por Stripe', async () => {
    await db.query('update public.orders set stripe_payment_intent = null where id = $1', [order.id]);
    expect(await executeRefund(await load(), { role: 'dueno', key: 'sk_test_1', stripe: fakeStripe().factory, rpc, log: quiet })).toEqual({ ok: false, error: 'no_payment_intent' });
  });
});
