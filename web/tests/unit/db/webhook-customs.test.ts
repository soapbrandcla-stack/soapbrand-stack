/*
 * De punta a punta sin red: el pago de un enlace de pago de un custom (evento firmado de
 * Stripe en modo test) entra por el webhook y la base apunta la señal, una sola vez.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import type { PGlite } from '@electric-sql/pglite';
import { handleEvent, RETRY_WINDOW_S, verifyEvent } from '@/modules/payments/webhook';
import { addStaff, as, asUser, freshDb } from './pg';

const SECRET = 'whsec_test_only'; // secreto de juguete: no es una clave real

let db: PGlite;
let custom: string;
beforeEach(async () => {
  db = await freshDb();
  const shop = await addStaff(db, 'tienda', 'Tienda');
  const one = async (sql: string, params: unknown[]) => (await asUser<{ r: unknown }>(db, shop, `select ${sql} as r`, params))[0]!.r;
  custom = String(await one('public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'cliente@correo.es', title: 'Chaqueta' })]));
  await one('public.admin_crm_custom_save($1::uuid, $2::jsonb)', [custom, JSON.stringify({ quote_lines: [{ concept: 'Todo', cents: 65_000 }] })]);
  await one('public.admin_crm_custom_move($1::uuid, $2, $3)', [custom, 'presupuesto', null]);
  await one('public.admin_crm_payment_link_save($1::uuid, $2, $3::int, $4, $5)', [custom, 'senal', 32_500, 'plink_test_e2e', 'https://buy.stripe.com/test_e2e']);
}, 60_000);

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const names = Object.keys(args).map((n, i) => n + ' => $' + (i + 1));
  return (await as<{ r: unknown }>(db, 'service_role', `select public.${fn}(${names.join(', ')}) as r`, Object.values(args)))[0]!.r;
};

function signedEvent(id: string) {
  const body = JSON.stringify({
    id, object: 'event', type: 'checkout.session.completed',
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'cs_test_e2e', object: 'checkout.session', payment_status: 'paid', amount_total: 32_500, currency: 'eur', payment_intent: 'pi_test_e2e',
      payment_link: 'plink_test_e2e', metadata: { custom_id: custom, kind: 'senal', origin: 'panel_custom' } } },
  });
  return verifyEvent(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }), SECRET);
}

describe('webhook de Stripe → enlace de pago del custom', () => {
  it('la señal queda cobrada y el encargo pasa a «Aceptado · señal»; el mismo evento otra vez no hace nada', async () => {
    const r = await handleEvent(signedEvent('evt_test_link'), rpc);
    expect(r).toMatchObject({ handled: true, custom: true, result: { status: 'recorded', moved: true } });
    const row = (await db.query<{ stage: string; deposit_cents: number }>('select stage, deposit_cents from public.customs where id = $1', [custom])).rows[0]!;
    expect(row).toEqual({ stage: 'senal', deposit_cents: 32_500 });
    expect(await handleEvent(signedEvent('evt_test_link'), rpc)).toMatchObject({ result: { status: 'duplicate' } });
    // Un pedido de la tienda no se toca: la sesión de un enlace no es un pedido.
    expect((await db.query(`select 1 from public.stripe_events where id = 'evt_test_link' and order_id is not null`)).rows).toHaveLength(0);
  });

  it('un reembolso de esa señal hecho en el Dashboard de Stripe se apunta en el custom (no da error ni reintenta)', async () => {
    await handleEvent(signedEvent('evt_test_link'), rpc);
    const body = JSON.stringify({ id: 'evt_test_refund', object: 'event', type: 'refund.updated', created: Math.floor(Date.now() / 1000),
      data: { object: { id: 're_test_e2e', object: 'refund', amount: 32_500, status: 'succeeded', payment_intent: 'pi_test_e2e' } } });
    const event = verifyEvent(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }), SECRET);
    const r = await handleEvent(event, async (fn, args) => rpc(fn, fn.endsWith('_refund_from_stripe') ? { ...args, p_refunds: JSON.stringify(args.p_refunds) } : args));
    expect(r).toMatchObject({ handled: true, custom: true, result: { status: 'refund_seen', custom_id: custom, refunded_cents: 32_500 } });
    expect(r.retry).toBeFalsy();
  });

  it('un reembolso que no se casa, con solo un enlace vigente esperando cobro (ningún pedido pendiente): plazo corto de 6 h', async () => {
    const refundEvent = (id: string, created: number) => {
      const body = JSON.stringify({ id, object: 'event', type: 'refund.created', created,
        data: { object: { id: 're_x', object: 'refund', amount: 100, status: 'succeeded', currency: 'eur', payment_intent: 'pi_otro' } } });
      return verifyEvent(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }), SECRET);
    };
    const call = (fn: string, args: Record<string, unknown>) => rpc(fn, fn.endsWith('_refund_from_stripe') ? { ...args, p_refunds: JSON.stringify(args.p_refunds) } : args);
    const now = Math.floor(Date.now() / 1000);
    expect(await handleEvent(refundEvent('evt_x1', now), call)).toEqual({ handled: true, retry: true, result: { status: 'unknown_payment', reason: 'live_link' } });
    expect(await handleEvent(refundEvent('evt_x2', now - RETRY_WINDOW_S - 60), call))
      .toEqual({ handled: false, ignored: true, result: { status: 'unknown_payment', reason: 'live_link' } });
  });
});
