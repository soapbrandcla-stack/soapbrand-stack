/*
 * Webhook de Stripe → reembolsos (sin red): eventos firmados entran por el
 * webhook y la base los apunta una sola vez, aunque el reembolso viniera del
 * panel o el evento se repita. Los pendientes no cuentan.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import type { PGlite } from '@electric-sql/pglite';
import { handleEvent, verifyEvent } from '@/modules/payments/webhook';
import { as, createOrder, freshDb, variantId } from './pg';

const SECRET = 'whsec_test_only'; // secreto de juguete: no es una clave real
let db: PGlite;
let order: { id: string; total: number };

beforeEach(async () => {
  db = await freshDb();
  const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_r']);
  await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_paid', 'cs_r', o.total_cents, 'pi_r']);
  order = { id: o.order_id, total: o.total_cents };
});

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const names = Object.keys(args).map((n, i) => `${n} => $${i + 1}${n === 'p_refunds' ? '::jsonb' : ''}`);
  const values = Object.values(args).map((v) => (typeof v === 'object' ? JSON.stringify(v) : v));
  return (await as<{ r: unknown }>(db, 'service_role', `select public.${fn}(${names.join(', ')}) as r`, values))[0]!.r;
};

function signed(id: string, type: string, object: object) {
  const body = JSON.stringify({ id, object: 'event', type, data: { object } });
  return verifyEvent(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }), SECRET);
}
const status = async () => (await db.query<{ status: string; refunded_cents: number }>('select status, refunded_cents from public.orders where id = $1', [order.id])).rows[0]!;
const count = async () => (await db.query('select * from public.order_refunds')).rows.length;

describe('webhook de Stripe → reembolsos', () => {
  it('refund.updated «succeeded» lo apunta; repetido o duplicado por charge.refunded, no cuenta dos veces', async () => {
    const refund = { id: 're_w1', object: 'refund', amount: order.total, status: 'succeeded', payment_intent: 'pi_r' };
    expect(await handleEvent(signed('evt_w1', 'refund.updated', refund), rpc)).toMatchObject({ handled: true, result: { status: 'refund_seen', order_status: 'refunded' } });
    expect(await handleEvent(signed('evt_w1', 'refund.updated', refund), rpc)).toMatchObject({ result: { status: 'duplicate' } });
    await handleEvent(signed('evt_w2', 'charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_r', refunds: { object: 'list', data: [refund] } }), rpc);
    expect(await count()).toBe(1);
    expect(await status()).toEqual({ status: 'refunded', refunded_cents: order.total });
  });

  it('un reembolso pendiente o un cargo sin lista no se apunta', async () => {
    expect((await handleEvent(signed('evt_p', 'refund.created', { id: 're_p', object: 'refund', amount: 100, status: 'pending', payment_intent: 'pi_r' }), rpc)).handled).toBe(false);
    expect((await handleEvent(signed('evt_c', 'charge.refunded', { id: 'ch_2', object: 'charge', payment_intent: 'pi_r', amount_refunded: 100 }), rpc)).handled).toBe(false);
    expect(await count()).toBe(0);
    expect((await status()).status).toBe('paid');
  });

  it('parcial: el pedido sigue pagado y el resultado no es un estado (no dispara el correo de «pagado»)', async () => {
    const r = await handleEvent(signed('evt_part', 'refund.updated', { id: 're_part', object: 'refund', amount: 500, status: 'succeeded', payment_intent: 'pi_r' }), rpc);
    expect((r.result as { status: string }).status).toBe('refund_seen');
    expect(await status()).toEqual({ status: 'paid', refunded_cents: 500 });
  });
});
