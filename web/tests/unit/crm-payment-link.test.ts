/*
 * Enlace de pago de la señal (Stripe Payment Link, solo modo test). Sin red:
 * el cliente de Stripe es un doble y la base, una función de mentira.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createPaymentLink, deactivatePaymentLink, linkIdempotencyKey, moneyText, paymentDue, paymentLinkParams, reusableLink,
  type PaymentLinkRow, type StripeLinks,
} from '@/modules/crm/payment-link';

const custom = { id: '11111111-1111-4111-8111-111111111111', number: 14, stage: 'presupuesto' as const, quote_cents: 145_000, deposit_cents: null, deposit_paid_at: null, paid_at: null };
const TEST_KEY = ['sk', 'test', 'solo_para_pruebas'].join('_'); // no es una clave real
const LIVE_KEY = ['sk', 'live', 'no_vale'].join('_');

const row = (o: Partial<PaymentLinkRow> = {}): PaymentLinkRow => ({
  id: 'l1', kind: 'senal', amount_cents: 72_500, url: 'https://buy.stripe.com/test_abc', stripe_link_id: 'plink_abc', active: true,
  created_at: '2026-12-19T10:00:00Z', created_by: 'Albert', deactivated_at: null, deactivated_by: null, paid_at: null, paid_cents: null, refunded_cents: 0, ...o,
});

function fakeStripe(over: Partial<StripeLinks['paymentLinks']> = {}) {
  const create = vi.fn(async () => ({ id: 'plink_new', url: 'https://buy.stripe.com/test_new' }));
  const update = vi.fn(async () => ({ id: 'plink_abc', active: false }));
  const client: StripeLinks = { paymentLinks: { create, update, ...over } };
  return { client, create, update, factory: vi.fn(() => client) };
}

describe('qué se cobra', () => {
  it('sin señal cobrada: la señal (la pactada o la mitad)', () => {
    expect(paymentDue(custom)).toEqual({ kind: 'senal', amountCents: 72_500 });
    expect(paymentDue({ ...custom, deposit_cents: 30_000 })).toEqual({ kind: 'senal', amountCents: 30_000 });
  });

  it('con la señal cobrada: el pendiente; cobrado del todo, nada', () => {
    expect(paymentDue({ ...custom, stage: 'produccion', deposit_cents: 72_500, deposit_paid_at: '2026-12-01T00:00:00Z' })).toEqual({ kind: 'final', amountCents: 72_500 });
    expect(paymentDue({ ...custom, stage: 'entregado', deposit_paid_at: '2026-12-01T00:00:00Z', paid_at: '2026-12-10T00:00:00Z' })).toBeNull();
  });

  it('sin precio, perdido, cobrado o por debajo del mínimo de Stripe (0,50 €): nada', () => {
    expect(paymentDue({ ...custom, quote_cents: null })).toBeNull();
    expect(paymentDue({ ...custom, stage: 'perdido' })).toBeNull();
    expect(paymentDue({ ...custom, stage: 'cobrado' })).toBeNull();
    expect(paymentDue({ ...custom, quote_cents: 60 })).toBeNull();
  });
});

describe('parámetros del enlace', () => {
  it('importe en céntimos, euros, tarjeta + Link + PayPal (sin Bizum), un solo pago y metadata del custom', () => {
    const p = paymentLinkParams(custom, { kind: 'senal', amountCents: 72_500 });
    expect(p.line_items).toEqual([{ quantity: 1, price_data: { currency: 'eur', unit_amount: 72_500, product_data: { name: 'Señal · CU-014' } } }]);
    expect(p.payment_method_types).toEqual(['card', 'link', 'paypal']);
    expect(p.restrictions).toEqual({ completed_sessions: { limit: 1 } });
    expect(p.metadata).toEqual({ custom_id: custom.id, kind: 'senal', custom: 'CU-014', origin: 'panel_custom' });
    expect(p.payment_intent_data?.metadata).toEqual(p.metadata);
    expect(JSON.stringify(p)).not.toMatch(/bizum/i);
  });

  it('el pago final se llama así', () => {
    expect(paymentLinkParams(custom, { kind: 'final', amountCents: 1000 }).line_items[0]!.price_data!.product_data!.name).toBe('Pago final · CU-014');
  });

  it('clave de idempotencia: por custom, tipo, importe e intento', () => {
    expect(linkIdempotencyKey(custom.id, { kind: 'senal', amountCents: 72_500 }, 0)).toBe(`custom-link:${custom.id}:senal:72500:0`);
  });

  it('se reutiliza el enlace vigente del mismo tipo e importe (ni pagado ni desactivado)', () => {
    const due = { kind: 'senal' as const, amountCents: 72_500 };
    expect(reusableLink([row()], due)?.id).toBe('l1');
    expect(reusableLink([row({ active: false })], due)).toBeNull();
    expect(reusableLink([row({ paid_at: '2026-12-19T11:00:00Z' })], due)).toBeNull();
    expect(reusableLink([row({ amount_cents: 70_000 })], due)).toBeNull();
    expect(reusableLink([row({ kind: 'final' })], due)).toBeNull();
  });
});

describe('crear el enlace', () => {
  const deps = (o: Record<string, unknown> = {}) => {
    const s = fakeStripe();
    const rpc = vi.fn(async () => ({ status: 'created', link: row({ id: 'l2', stripe_link_id: 'plink_new', url: 'https://buy.stripe.com/test_new' }) }));
    return { s, rpc, deps: { role: 'tienda' as const, key: TEST_KEY, stripe: s.factory, rpc, links: [] as PaymentLinkRow[], log: vi.fn(), ...o } };
  };

  it('crea en Stripe con su clave de idempotencia y lo guarda en el custom', async () => {
    const { s, rpc, deps: d } = deps();
    const r = await createPaymentLink(custom, d);
    expect(r).toEqual({ ok: true, reused: false, link: expect.objectContaining({ url: 'https://buy.stripe.com/test_new' }) });
    expect(s.factory).toHaveBeenCalledWith(TEST_KEY);
    expect(s.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ kind: 'senal' }) }), { idempotencyKey: `custom-link:${custom.id}:senal:72500:0` });
    expect(rpc).toHaveBeenCalledWith('admin_crm_payment_link_save', { p_custom: custom.id, p_kind: 'senal', p_amount: 72_500, p_stripe_id: 'plink_new', p_url: 'https://buy.stripe.com/test_new' });
  });

  it('al crear el de un importe nuevo, desactiva (en Stripe y en la base) los vigentes que ya no tocan', async () => {
    const old = row({ id: 'l0', amount_cents: 70_000, stripe_link_id: 'plink_old' });
    const done = row({ id: 'lp', stripe_link_id: 'plink_pagado', paid_at: '2026-12-01T00:00:00Z', active: false });
    const { s, rpc, deps: d } = deps({ links: [old, done] });
    const r = await createPaymentLink(custom, d);
    expect(r).toEqual({ ok: true, reused: false, link: expect.objectContaining({ id: 'l2' }), retired: 1, retireFailed: 0 });
    expect(s.update).toHaveBeenCalledTimes(1);
    expect(s.update).toHaveBeenCalledWith('plink_old', { active: false });
    expect(rpc).toHaveBeenCalledWith('admin_crm_payment_link_deactivate', { p_id: 'l0' });
  });

  it('si Stripe no desactiva uno viejo, el nuevo queda creado igual y se avisa', async () => {
    const old = row({ id: 'l0', amount_cents: 70_000, stripe_link_id: 'plink_old' });
    const s = fakeStripe({ update: vi.fn(async () => { throw Object.assign(new Error('x'), { type: 'StripeConnectionError' }); }) });
    const rpc = vi.fn(async () => ({ status: 'created', link: row({ id: 'l2', stripe_link_id: 'plink_new' }) }));
    const r = await createPaymentLink(custom, { role: 'tienda', key: TEST_KEY, stripe: s.factory, rpc, links: [old], log: vi.fn() });
    expect(r).toMatchObject({ ok: true, reused: false, retired: 0, retireFailed: 1 });
    expect(rpc).not.toHaveBeenCalledWith('admin_crm_payment_link_deactivate', expect.anything());
  });

  it('si ya hay uno vigente para ese importe, lo reutiliza sin llamar a Stripe', async () => {
    const { s, rpc, deps: d } = deps({ links: [row()] });
    const r = await createPaymentLink(custom, d);
    expect(r).toEqual({ ok: true, reused: true, link: expect.objectContaining({ id: 'l1' }) });
    expect(s.factory).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('el intento cuenta los enlaces anteriores de ese importe (tras desactivar, uno nuevo)', async () => {
    const { s, deps: d } = deps({ links: [row({ active: false })] });
    await createPaymentLink(custom, d);
    expect(s.create).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: `custom-link:${custom.id}:senal:72500:1` });
  });

  it('se niega con una clave que no es de prueba, sin llamar a Stripe ni decir la clave', async () => {
    const { s, deps: d } = deps({ key: LIVE_KEY });
    const r = await createPaymentLink(custom, d);
    expect(r).toEqual({ ok: false, error: 'stripe_live' });
    expect(s.factory).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toContain('live_no_vale');
  });

  it('una clave restringida (rk_test_) tampoco vale: el panel solo llama con sk_test_', async () => {
    const { s, deps: d } = deps({ key: ['rk', 'test', 'x'].join('_') });
    expect(await createPaymentLink(custom, d)).toEqual({ ok: false, error: 'stripe_live' });
    expect(s.factory).not.toHaveBeenCalled();
  });

  it('sin Stripe configurado: aviso y ninguna llamada', async () => {
    const { s, deps: d } = deps({ key: undefined });
    expect(await createPaymentLink(custom, d)).toEqual({ ok: false, error: 'stripe_missing' });
    expect(s.factory).not.toHaveBeenCalled();
  });

  it('el taller no puede; sin nada que cobrar, tampoco', async () => {
    expect(await createPaymentLink(custom, deps({ role: 'taller' }).deps)).toEqual({ ok: false, error: 'forbidden' });
    expect(await createPaymentLink({ ...custom, quote_cents: null }, deps().deps)).toEqual({ ok: false, error: 'nothing_due' });
  });

  it('Stripe falla: error sin detalles de la clave; la base no se toca', async () => {
    const { s, rpc, deps: d } = deps();
    s.create.mockRejectedValueOnce(Object.assign(new Error('boom'), { type: 'StripeAuthenticationError' }));
    expect(await createPaymentLink(custom, d)).toEqual({ ok: false, error: 'stripe_error' });
    expect(rpc).not.toHaveBeenCalled();
    expect(String(d.log.mock.calls[0]?.[0])).not.toContain(TEST_KEY);
  });

  it('Stripe responde pero la base no lo guarda: error (reintentar repite el mismo enlace por la clave de idempotencia)', async () => {
    const { rpc, deps: d } = deps();
    rpc.mockRejectedValueOnce(new Error('amount_mismatch'));
    expect(await createPaymentLink(custom, d)).toEqual({ ok: false, error: 'amount_mismatch' });
  });
});

describe('desactivar el enlace', () => {
  it('lo desactiva en Stripe y lo apunta en la base', async () => {
    const s = fakeStripe();
    const rpc = vi.fn(async () => ({ status: 'deactivated' }));
    const r = await deactivatePaymentLink(row(), { role: 'dueno', key: TEST_KEY, stripe: s.factory, rpc, log: vi.fn() });
    expect(r).toEqual({ ok: true });
    expect(s.update).toHaveBeenCalledWith('plink_abc', { active: false });
    expect(rpc).toHaveBeenCalledWith('admin_crm_payment_link_deactivate', { p_id: 'l1' });
  });

  it('ya inactivo o pagado: no llama a Stripe', async () => {
    const s = fakeStripe();
    const rpc = vi.fn();
    expect(await deactivatePaymentLink(row({ active: false }), { role: 'dueno', key: TEST_KEY, stripe: s.factory, rpc, log: vi.fn() })).toEqual({ ok: false, error: 'link_inactive' });
    expect(s.factory).not.toHaveBeenCalled();
  });

  it('clave que no es de prueba o sin Stripe: no se toca nada', async () => {
    const s = fakeStripe();
    const rpc = vi.fn();
    expect(await deactivatePaymentLink(row(), { role: 'dueno', key: LIVE_KEY, stripe: s.factory, rpc, log: vi.fn() })).toEqual({ ok: false, error: 'stripe_live' });
    expect(await deactivatePaymentLink(row(), { role: 'dueno', key: '', stripe: s.factory, rpc, log: vi.fn() })).toEqual({ ok: false, error: 'stripe_missing' });
    expect(s.factory).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('errores de la base y del panel → texto', () => {
  it('todos los que lanza la migración de enlaces llegan a la URL y tienen su texto', async () => {
    const { readFileSync } = await import('node:fs');
    const { errorCode } = await import('@/modules/crm/errors');
    const { PAYMENT_LINK_ERROR_TEXT, LINK_URL_ERROR } = await import('@/modules/crm/payment-link');
    const sql = readFileSync(new URL('../../supabase/migrations/20261219100000_panel_customs_pagos.sql', import.meta.url), 'utf8');
    // Los de private.custom_move ya tenían texto (MOVE_ERROR_TEXT y Flash); los nuevos, aquí.
    const old = ['forbidden', 'unknown_custom', 'custom_closed', 'unknown_customer', 'reason_required', 'invalid_stage', 'reopen_to_solicitud', 'quote_required'];
    const codes = [...new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]!))].filter((c) => !old.includes(c));
    expect(codes.sort()).toEqual(['amount_mismatch', 'invalid_link', 'nothing_due', 'unknown_link']);
    for (const c of codes) {
      expect(errorCode(c), c).toBe(c);
      expect(PAYMENT_LINK_ERROR_TEXT[c], c).toBeTruthy();
    }
    for (const c of Object.values(LINK_URL_ERROR)) expect(PAYMENT_LINK_ERROR_TEXT[c], c).toBeTruthy();
    expect(JSON.stringify(PAYMENT_LINK_ERROR_TEXT)).not.toMatch(/sk_test_[A-Za-z0-9]/);
  });
});

describe('importe en otra divisa (cobro a revisar)', () => {
  it('como private.money_text: código en mayúsculas y dos decimales, sin decimales en las divisas que no los tienen', () => {
    expect(moneyText('usd', 78_000)).toBe('USD 780.00');
    expect(moneyText('jpy', 12_000)).toBe('JPY 12000');
    expect(moneyText(null, null)).toBe('—');
  });
});
