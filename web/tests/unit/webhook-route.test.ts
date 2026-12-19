/*
 * POST /api/stripe/webhook (sin red ni base): un reembolso que llega antes que
 * su pago contesta con error para que Stripe lo reintente, y deja un aviso en
 * los logs sin datos personales; los reembolsos no mandan correos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';

const SECRET = 'whsec_test_only'; // secreto de juguete: no es una clave real

const state = vi.hoisted(() => ({
  rpc: vi.fn<(fn: string, args: Record<string, unknown>) => Promise<unknown>>(),
  notify: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock('@/lib/supabase-service', () => ({ serviceRpc: (fn: string, args: Record<string, unknown>) => state.rpc(fn, args) }));
vi.mock('@/modules/mail/notify', () => ({ notifyOrder: (...a: unknown[]) => state.notify(...a) }));
vi.mock('@/modules/mail/send', () => ({ mailConfigured: () => true, sendMail: async () => {} }));

const { POST } = await import('@/app/api/stripe/webhook/route');

function request(id: string, type: string, object: object, created = Math.floor(Date.now() / 1000)) {
  const body = JSON.stringify({ id, object: 'event', type, created, data: { object } });
  return new Request('http://localhost/api/stripe/webhook', {
    method: 'POST', body,
    headers: { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) },
  });
}

const refund = (pi: string) => ({ id: 're_1', object: 'refund', amount: 100, status: 'succeeded', currency: 'eur', payment_intent: pi });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  state.rpc.mockReset();
  state.notify.mockClear();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('webhook de Stripe: reembolsos', () => {
  it('reembolso de un pago que aún no está apuntado: 500 para que Stripe reintente y aviso sin datos personales', async () => {
    state.rpc.mockResolvedValue({ status: 'unknown_payment' });
    const res = await POST(request('evt_early', 'refund.created', refund('pi_123')));
    expect(res.status).toBe(500);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0]!.join(' ');
    expect(line).toContain('evt_early');
    expect(line).toContain('refund.created');
    expect(line).not.toMatch(/@|pi_123/);
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('reembolso de un cobro por enlace de un custom (Dashboard de Stripe): se apunta en el custom, 200 y ningún correo', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe'
      ? { status: 'unknown_payment' }
      : { status: 'refund_seen', custom_id: 'c1', refunded_cents: 100, refunds: [{ id: 're_1', result: 'recorded' }] }));
    const res = await POST(request('evt_cu', 'refund.updated', refund('pi_link')));
    expect(res.status).toBe(200);
    expect(state.rpc.mock.calls.map((c) => c[0])).toEqual(['orders_refund_from_stripe', 'customs_refund_from_stripe']);
    expect(state.rpc.mock.calls[1]![1]).toEqual({ p_event_id: 'evt_cu', p_type: 'refund.updated', p_payment_intent: 'pi_link',
      p_refunds: [{ id: 're_1', amount: 100, status: 'succeeded', currency: 'eur' }] });
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('reembolso de un pago que no es ni de la tienda ni de un custom: 200 (se ignora) y una línea en el log, sin datos personales', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe' ? { status: 'unknown_payment' } : { status: 'ignored' }));
    const res = await POST(request('evt_ajeno', 'refund.created', refund('pi_999')));
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_ajeno.*se ignora/);
    expect(warn.mock.calls[0]!.join(' ')).not.toMatch(/@|pi_999/);
  });

  it('reembolso desconocido con solo un enlace de custom vigente, más viejo que 6 h: 200 (se ignora) y el log dice por qué', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe' ? { status: 'unknown_payment' } : { status: 'unknown_payment', reason: 'live_link' }));
    const res = await POST(request('evt_viejo', 'refund.created', refund('pi_123'), Math.floor(Date.now() / 1000) - 7 * 3600));
    expect(res.status).toBe(200);
    const line = warn.mock.calls[0]!.join(' ');
    expect(line).toMatch(/evt_viejo.*enlace de pago de custom.*se ignora/);
    expect(line).not.toMatch(/no es de un pedido ni de un custom|pi_123/);
  });

  it('reembolso desconocido con un pedido de la tienda aún sin confirmar: Stripe sigue reintentando pasadas las 6 h (como antes)', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe' ? { status: 'unknown_payment' } : { status: 'unknown_payment', reason: 'pending_order' }));
    const res = await POST(request('evt_tarde', 'refund.created', refund('pi_123'), Math.floor(Date.now() / 1000) - 7 * 3600));
    expect(res.status).toBe(500);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_tarde.*Stripe lo reintentará/);
  });

  it('sin motivo (base vieja o respuesta rara): también el plazo largo, nunca se pierde antes de tiempo', async () => {
    state.rpc.mockResolvedValue({ status: 'unknown_payment' });
    const res = await POST(request('evt_sin', 'refund.created', refund('pi_123'), Math.floor(Date.now() / 1000) - 7 * 3600));
    expect(res.status).toBe(500);
  });

  it('pedido aún sin confirmar pasados ~3 días: 200 y el log pide reenviarlo desde Stripe, sin datos personales', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe' ? { status: 'unknown_payment' } : { status: 'unknown_payment', reason: 'pending_order' }));
    const res = await POST(request('evt_3d', 'refund.created', refund('pi_123'), Math.floor(Date.now() / 1000) - 73 * 3600));
    expect(res.status).toBe(200);
    const line = warn.mock.calls[0]!.join(' ');
    expect(line).toMatch(/evt_3d.*pedido aún sin confirmar.*reenvíalo desde Stripe/);
    expect(line).not.toMatch(/no es de un pedido ni de un custom|@|pi_123/);
  });

  it('reembolso en otra divisa de un enlace de custom: 200 y aviso de revisar', async () => {
    state.rpc.mockImplementation(async (fn) => (fn === 'orders_refund_from_stripe'
      ? { status: 'unknown_payment' }
      : { status: 'refund_seen', custom_id: 'c1', refunded_cents: 0, review: 'divisa', refunds: [{ id: 're_1', result: 'needs_review' }] }));
    const res = await POST(request('evt_usd', 'refund.updated', { ...refund('pi_link'), currency: 'usd' }));
    expect(res.status).toBe(200);
    expect(state.rpc.mock.calls[1]![1]).toMatchObject({ p_refunds: [{ id: 're_1', amount: 100, status: 'succeeded', currency: 'usd' }] });
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_usd.*a revisar: divisa/);
  });

  it('charge.refunded: la divisa de cada reembolso (o la del cargo) llega a la base', async () => {
    state.rpc.mockResolvedValue({ status: 'refund_seen', order_status: 'paid', order_id: 'o1', refunds: [] });
    await POST(request('evt_ch', 'charge.refunded', { id: 'ch_1', object: 'charge', currency: 'usd', payment_intent: 'pi_1',
      refunds: { object: 'list', data: [{ id: 're_a', object: 'refund', amount: 100, status: 'succeeded', currency: 'gbp' }, { id: 're_b', object: 'refund', amount: 50, status: 'succeeded' }] } }));
    expect(state.rpc.mock.calls[0]![1]).toMatchObject({ p_refunds: [{ id: 're_a', amount: 100, currency: 'gbp' }, { id: 're_b', amount: 50, currency: 'usd' }] });
  });

  it('reembolso apuntado: 200 y ningún correo', async () => {
    state.rpc.mockResolvedValue({ status: 'refund_seen', order_status: 'paid', order_id: 'o1', refunds: [{ id: 're_1', result: 'recorded' }] });
    const res = await POST(request('evt_ok', 'refund.updated', refund('pi_123')));
    expect(res.status).toBe(200);
    expect(state.notify).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('reembolso que no cuadra con el pedido: 200 (reintentar no lo arregla) y aviso en los logs', async () => {
    state.rpc.mockResolvedValue({ status: 'refund_seen', order_status: 'refunded', order_id: 'o1', refunds: [{ id: 're_1', result: 'not_refundable' }] });
    const res = await POST(request('evt_raro', 'refund.updated', refund('pi_123')));
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_raro.*not_refundable/);
  });

  it('el pago confirmado sí manda el correo', async () => {
    state.rpc.mockResolvedValue({ status: 'paid', order_id: 'o1' });
    const res = await POST(request('evt_paid', 'checkout.session.completed', { id: 'cs_1', object: 'checkout.session', payment_status: 'paid', amount_total: 100, payment_intent: 'pi_1' }));
    expect(res.status).toBe(200);
    expect(state.notify).toHaveBeenCalledTimes(1);
  });
});

describe('webhook de Stripe: método de pago (charge.succeeded)', () => {
  const charge = (pi: string) => ({ id: 'ch_1', object: 'charge', status: 'succeeded', payment_intent: pi, payment_method_details: { type: 'card' } });

  it('cargo antes que la sesión, o que no es de la tienda: 200, sin aviso y sin correo (el método espera en la base)', async () => {
    state.rpc.mockResolvedValue({ status: 'deferred' });
    const res = await POST(request('evt_ch_early', 'charge.succeeded', charge('pi_123')));
    expect(res.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith('orders_payment_method_from_stripe', { p_event_id: 'evt_ch_early', p_payment_intent: 'pi_123', p_method: 'card' });
    expect(warn).not.toHaveBeenCalled();
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('cargo de un pedido ya pagado: 200', async () => {
    state.rpc.mockResolvedValue({ status: 'method_saved', order_id: 'o1' });
    const res = await POST(request('evt_ch_ok', 'charge.succeeded', charge('pi_123')));
    expect(res.status).toBe(200);
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('firma mala: 400 y no se toca la base', async () => {
    const body = JSON.stringify({ id: 'evt_bad', object: 'event', type: 'charge.succeeded', data: { object: charge('pi_123') } });
    const res = await POST(new Request('http://localhost/api/stripe/webhook', { method: 'POST', body, headers: { 'stripe-signature': 't=1,v1=00' } }));
    expect(res.status).toBe(400);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe('webhook de Stripe: enlace de pago de un custom (checkout.session.completed con payment_link)', () => {
  const session = (o: Record<string, unknown> = {}) => ({
    id: 'cs_link', object: 'checkout.session', payment_status: 'paid', amount_total: 72_500, currency: 'eur', payment_intent: 'pi_link',
    payment_link: 'plink_1', metadata: { custom_id: '11111111-1111-4111-8111-111111111111', kind: 'senal', origin: 'panel_custom' }, ...o,
  });

  it('apunta el cobro en el custom (no en un pedido) con el importe de Stripe y no manda ningún correo', async () => {
    state.rpc.mockResolvedValue({ status: 'recorded', custom_id: '11111111-1111-4111-8111-111111111111', kind: 'senal', amount_cents: 72_500, moved: true });
    const res = await POST(request('evt_link', 'checkout.session.completed', session()));
    expect(res.status).toBe(200);
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(state.rpc).toHaveBeenCalledWith('customs_payment_from_stripe', {
      p_event_id: 'evt_link', p_payment_link: 'plink_1', p_session: 'cs_link', p_amount_total: 72_500, p_payment_intent: 'pi_link',
      p_currency: 'eur', p_amount_eur: 72_500,
    });
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('divisa: en euros va el importe tal cual; convertido por Stripe (Adaptive Pricing), el de origen en euros; en otra divisa sin conversión, null', async () => {
    state.rpc.mockResolvedValue({ status: 'recorded' });
    await POST(request('evt_eur', 'checkout.session.completed', session({ currency: 'eur' })));
    await POST(request('evt_fx', 'checkout.session.completed', session({ currency: 'usd', amount_total: 78_000,
      currency_conversion: { source_currency: 'eur', amount_total: 72_500, amount_subtotal: 72_500, fx_rate: '1.0758' } })));
    await POST(request('evt_usd', 'checkout.session.completed', session({ currency: 'usd', amount_total: 78_000 })));
    expect(state.rpc.mock.calls.map((c) => [c[1].p_currency, c[1].p_amount_total, c[1].p_amount_eur])).toEqual([
      ['eur', 72_500, 72_500], ['usd', 78_000, 72_500], ['usd', 78_000, null],
    ]);
  });

  it('cobro en otra divisa que queda a revisar: 200, sin correo y aviso en el log sin datos personales', async () => {
    state.rpc.mockResolvedValue({ status: 'needs_review', custom_id: 'c1', kind: 'senal' });
    const res = await POST(request('evt_usd', 'checkout.session.completed', session({ currency: 'usd', customer_details: { email: 'cliente@correo.es' } })));
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_usd.*needs_review/);
    expect(warn.mock.calls[0]!.join(' ')).not.toMatch(/@/);
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('cobro apuntado que no ha podido cambiar de fase: 200 y aviso en el log', async () => {
    state.rpc.mockResolvedValue({ status: 'recorded', custom_id: 'c1', kind: 'senal', amount_cents: 72_500, moved: false, review: 'fase' });
    const res = await POST(request('evt_fase', 'checkout.session.completed', session()));
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_fase.*a revisar: fase/);
  });

  it('enlace del panel que la base aún no tiene: 500 para que Stripe reintente, sin datos personales en el aviso', async () => {
    state.rpc.mockResolvedValue({ status: 'unknown_link' });
    const res = await POST(request('evt_early_link', 'checkout.session.completed', session({ customer_details: { email: 'cliente@correo.es' } })));
    expect(res.status).toBe(500);
    expect(warn.mock.calls[0]!.join(' ')).not.toMatch(/@/);
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('enlace del panel que la base sigue sin tener pasado el plazo de reintento (p. ej. creado en otro entorno con la misma cuenta): 200 y aviso', async () => {
    state.rpc.mockResolvedValue({ status: 'unknown_link' });
    const res = await POST(request('evt_otro_entorno', 'checkout.session.completed', session(), Math.floor(Date.now() / 1000) - 6 * 3600 - 60));
    expect(res.status).toBe(200);
    expect(warn.mock.calls[0]!.join(' ')).toMatch(/evt_otro_entorno.*unknown_link/);
  });

  it('enlace creado fuera del panel (sin metadata del custom) que la base no conoce: 200 y nada que reintentar', async () => {
    state.rpc.mockResolvedValue({ status: 'unknown_link' });
    const res = await POST(request('evt_dash', 'checkout.session.completed', session({ metadata: {} })));
    expect(res.status).toBe(200);
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('una visita al enlace que caduca sin pagar (checkout.session.expired de un Payment Link): 200, sin tocar la base ni ensuciar el log', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const type of ['checkout.session.expired', 'checkout.session.async_payment_failed']) {
      const res = await POST(request(`evt_${type}`, type, session({ payment_status: 'unpaid', status: 'expired' })));
      expect(res.status, type).toBe(200);
    }
    expect(state.rpc).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('sin cobrar todavía (payment_status distinto de paid): no se apunta nada', async () => {
    const res = await POST(request('evt_unpaid', 'checkout.session.completed', session({ payment_status: 'unpaid' })));
    expect(res.status).toBe(200);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
