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

function request(id: string, type: string, object: object) {
  const body = JSON.stringify({ id, object: 'event', type, data: { object } });
  return new Request('http://localhost/api/stripe/webhook', {
    method: 'POST', body,
    headers: { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) },
  });
}

const refund = (pi: string) => ({ id: 're_1', object: 'refund', amount: 100, status: 'succeeded', payment_intent: pi });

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
