/*
 * Enlaces de pago de un custom (20261219100000_panel_customs_pagos.sql), en PGlite:
 * guardar, reutilizar y desactivar (dueño y tienda, aal2, auditado) y el cobro que
 * apunta el webhook (solo service_role, idempotente por evento, el importe de Stripe manda).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string, inactive: string;
let custom: string, customer: string;

const one = async <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = [], aal = 'aal2') =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const save = (user: string, kind: string, amount: number, id = 'plink_test_1', url = 'https://buy.stripe.com/test_1', c = custom) =>
  one<{ status: string; link: Record<string, unknown> }>(user, 'public.admin_crm_payment_link_save($1::uuid, $2, $3::int, $4, $5)', [c, kind, amount, id, url]);
const links = (user: string, c = custom) => one<{ due: { kind: string; amount_cents: number } | null; links: Record<string, unknown>[] }>(user, 'public.admin_crm_payment_links($1::uuid)', [c]);
/** Por defecto en euros (el importe en EUR es el cobrado); con otra divisa, eur es el importe convertido o null. */
const pay = async (event: string, link: string, amount: number, fx: { currency: string; eur: number | null } = { currency: 'eur', eur: amount }) =>
  (await as<{ r: Record<string, unknown> }>(db, 'service_role',
    `select public.customs_payment_from_stripe(p_event_id => $1, p_payment_link => $2, p_session => $3, p_amount_total => $4::int,
       p_payment_intent => $5, p_currency => $6, p_amount_eur => $7::int) as r`,
    [event, link, `cs_test_${event}`, amount, `pi_test_${event}`, fx.currency, fx.eur]))[0]!.r;
const customRow = async () => (await db.query<Record<string, unknown>>('select stage, deposit_cents, deposit_paid_at, paid_at from public.customs where id = $1', [custom])).rows[0]!;
const audit = async (action: string) => (await db.query<{ user_id: string | null; origin: string; target: string; detail: Record<string, unknown> }>(
  'select user_id, origin, target, detail from private.audit where action = $1 order by id', [action])).rows;
const events = async (kind: string) => (await db.query<{ body: string }>('select body from public.custom_events where custom_id = $1 and kind = $2 order by created_at, body', [custom, kind])).rows.map((r) => r.body);

beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Taller');
  inactive = await addStaff(db, 'tienda', 'Antigua');
  await db.query('update public.staff set active = false where user_id = $1', [inactive]);
  custom = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'cliente@correo.es', name: 'Cliente', title: 'Chaqueta' })]);
  customer = (await db.query<{ customer_id: string }>('select customer_id from public.customs where id = $1', [custom])).rows[0]!.customer_id;
  await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [custom, JSON.stringify({ quote_lines: [{ concept: 'Todo', cents: 145_000 }] })]);
  await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [custom, 'presupuesto', null]);
}, 60_000);

describe('guardar, reutilizar y desactivar', () => {
  it('lo que toca cobrar: la señal (mitad del presupuesto) y ningún enlace todavía', async () => {
    expect(await links(shop)).toEqual({ due: { kind: 'senal', amount_cents: 72_500 }, links: [] });
  });

  it('guarda el enlace con fecha y quién lo creó, lo apunta en el historial y en el registro (antes/después)', async () => {
    const r = await save(shop, 'senal', 72_500);
    expect(r.status).toBe('created');
    const list = (await links(owner)).links;
    expect(list).toEqual([expect.objectContaining({ kind: 'senal', amount_cents: 72_500, url: 'https://buy.stripe.com/test_1', stripe_link_id: 'plink_test_1',
      active: true, created_by: 'Tienda', paid_at: null })]);
    expect(list[0]!.created_at).toBeTruthy();
    expect(await events('pago')).toEqual(['Enlace de pago creado (señal): 725 €. No se ha enviado ningún correo.']);
    expect(await audit('payment_link_create')).toEqual([expect.objectContaining({ user_id: shop, origin: 'panel', target: custom,
      detail: expect.objectContaining({ kind: { antes: null, despues: 'senal' }, amount_cents: { antes: null, despues: 72_500 }, active: { antes: null, despues: true } }) })]);
  });

  it('una vez por importe: si ya hay uno vigente, devuelve ese y no crea otro', async () => {
    await save(shop, 'senal', 72_500);
    const again = await save(owner, 'senal', 72_500, 'plink_test_2', 'https://buy.stripe.com/test_2');
    expect(again).toMatchObject({ status: 'existing', link: { stripe_link_id: 'plink_test_1' } });
    const same = await save(owner, 'senal', 72_500);
    expect(same.status).toBe('existing');
    expect((await links(shop)).links).toHaveLength(1);
  });

  it('el importe y el tipo tienen que ser los que tocan; sin precio no hay enlace; id y URL de Stripe con su forma', async () => {
    await expect(save(shop, 'senal', 70_000)).rejects.toThrow(/amount_mismatch/);
    await expect(save(shop, 'final', 72_500)).rejects.toThrow(/amount_mismatch/);
    await expect(save(shop, 'senal', 72_500, 'nada')).rejects.toThrow(/invalid_link/);
    await expect(save(shop, 'senal', 72_500, 'plink_x', 'http://inseguro.example')).rejects.toThrow(/invalid_link/);
    // Solo enlaces de Stripe (buy.stripe.com), aunque alguien llame a la función sin pasar por el panel.
    await expect(save(shop, 'senal', 72_500, 'plink_x', 'https://otro-sitio.example/pagar')).rejects.toThrow(/invalid_link/);
    await expect(save(shop, 'senal', 72_500, 'plink_x', 'https://buy.stripe.com.otro-sitio.example/test_1')).rejects.toThrow(/invalid_link/);
    await expect(save(shop, 'senal', 72_500, 'plink_x', 'https://buy.stripe.com/test_1?x=<script>')).rejects.toThrow(/invalid_link/);
    await expect(db.query(`insert into public.custom_payment_links (custom_id, kind, amount_cents, stripe_link_id, url)
      values ($1, 'senal', 100, 'plink_directo', 'https://otro-sitio.example/x')`, [custom])).rejects.toThrow(/check constraint/);
    const bare = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ customer_id: customer, title: 'Sin precio' })]);
    await expect(save(shop, 'senal', 72_500, 'plink_y', 'https://buy.stripe.com/test_y', bare)).rejects.toThrow(/nothing_due/);
  });

  it('desactivar: queda inactivo con quién y cuándo, auditado; luego se puede crear otro del mismo importe', async () => {
    const { link } = await save(shop, 'senal', 72_500);
    const r = await one<{ status: string }>(owner, 'public.admin_crm_payment_link_deactivate($1::uuid)', [link.id]);
    expect(r.status).toBe('deactivated');
    expect((await links(shop)).links[0]).toMatchObject({ active: false, deactivated_by: 'Albert' });
    expect(await audit('payment_link_deactivate')).toEqual([expect.objectContaining({ user_id: owner, target: custom,
      detail: expect.objectContaining({ active: { antes: true, despues: false } }) })]);
    expect((await one<{ status: string }>(owner, 'public.admin_crm_payment_link_deactivate($1::uuid)', [link.id])).status).toBe('already_inactive');
    expect((await save(shop, 'senal', 72_500, 'plink_test_2', 'https://buy.stripe.com/test_2')).status).toBe('created');
    expect((await links(shop)).links).toHaveLength(2);
  });

  it('cliente suprimido: no se crean enlaces nuevos, pero se puede desactivar uno que ya estaba', async () => {
    const { link } = await save(shop, 'senal', 72_500);
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    await expect(save(shop, 'senal', 72_500, 'plink_test_2', 'https://buy.stripe.com/test_2')).rejects.toThrow(/unknown_customer/);
    expect((await one<{ status: string }>(shop, 'public.admin_crm_payment_link_deactivate($1::uuid)', [link.id])).status).toBe('deactivated');
  });
});

describe('permisos y RLS', () => {
  it('taller, sin segundo factor, inactivo y anónimo: las tres funciones fallan', async () => {
    const { link } = await save(shop, 'senal', 72_500);
    const calls: [string, unknown[]][] = [
      ['public.admin_crm_payment_links($1::uuid)', [custom]],
      ['public.admin_crm_payment_link_save($1::uuid, $2, $3::int, $4, $5)', [custom, 'senal', 72_500, 'plink_z', 'https://buy.stripe.com/test_z']],
      ['public.admin_crm_payment_link_deactivate($1::uuid)', [link.id]],
    ];
    for (const [sql, params] of calls) {
      await expect(one(workshop, sql, params), `taller ${sql}`).rejects.toThrow(/forbidden/);
      await expect(one(owner, sql, params, 'aal1'), `aal1 ${sql}`).rejects.toThrow(/forbidden/);
      await expect(one(inactive, sql, params), `inactivo ${sql}`).rejects.toThrow(/forbidden/);
      await expect(as(db, 'anon', `select ${sql}`, params), `anon ${sql}`).rejects.toThrow(/permission denied/);
    }
  });

  it('la tabla no se lee ni se escribe directamente (anon ni authenticated)', async () => {
    await expect(as(db, 'anon', 'select * from public.custom_payment_links')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, 'select * from public.custom_payment_links')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, `update public.custom_payment_links set active = false`)).rejects.toThrow(/permission denied/);
    const rls = (await db.query<{ r: boolean }>(`select relrowsecurity as r from pg_class where oid = 'public.custom_payment_links'::regclass`)).rows[0]!.r;
    expect(rls).toBe(true);
  });

  it('la función del webhook: solo service_role', async () => {
    const r = (await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`select
      has_function_privilege('anon', 'public.customs_payment_from_stripe(text, text, text, integer, text, text, integer)', 'execute') as anon,
      has_function_privilege('authenticated', 'public.customs_payment_from_stripe(text, text, text, integer, text, text, integer)', 'execute') as auth,
      has_function_privilege('service_role', 'public.customs_payment_from_stripe(text, text, text, integer, text, text, integer)', 'execute') as svc`)).rows[0]!;
    expect(r).toEqual({ anon: false, auth: false, svc: true });
  });
});

describe('cobro por el webhook', () => {
  it('señal pagada: la apunta con el importe de Stripe, pasa a «Aceptado · señal» por la regla de la base y queda auditado', async () => {
    await save(shop, 'senal', 72_500);
    const r = await pay('evt_1', 'plink_test_1', 70_000);
    expect(r).toMatchObject({ status: 'recorded', custom_id: custom, kind: 'senal', amount_cents: 70_000, moved: true });
    const c = await customRow();
    expect(c).toMatchObject({ stage: 'senal', deposit_cents: 70_000 });
    expect(c.deposit_paid_at).toBeTruthy();
    expect((await links(shop)).links[0]).toMatchObject({ active: false, paid_cents: 70_000 });
    expect(await events('fase')).toContain('Pasa a «senal»');
    expect(await events('pago')).toContain('Señal cobrada por enlace de pago: 700 € (lo dice Stripe; el enlace era de 725 €).');
    const a = await audit('custom_payment');
    expect(a).toEqual([expect.objectContaining({ user_id: null, origin: 'trigger', target: custom,
      detail: expect.objectContaining({ stage: { antes: 'presupuesto', despues: 'senal' }, deposit_cents: { antes: null, despues: 70_000 } }) })]);
    expect((await db.query<{ custom_id: string }>(`select custom_id from public.stripe_events where id = 'evt_1'`)).rows[0]!.custom_id).toBe(custom);
    // Pendiente que toca después: el presupuesto menos lo cobrado de verdad.
    expect((await links(shop)).due).toEqual({ kind: 'final', amount_cents: 75_000 });
  });

  it('idempotente: el mismo evento dos veces no cobra dos veces', async () => {
    await save(shop, 'senal', 72_500);
    await pay('evt_1', 'plink_test_1', 72_500);
    expect(await pay('evt_1', 'plink_test_1', 72_500)).toMatchObject({ status: 'duplicate' });
    expect(await audit('custom_payment')).toHaveLength(1);
    expect((await events('pago')).filter((b) => b.startsWith('Señal cobrada'))).toHaveLength(1);
  });

  it('otro evento por un enlace ya pagado: no cambia el encargo y queda para revisar', async () => {
    await save(shop, 'senal', 72_500);
    await pay('evt_1', 'plink_test_1', 72_500);
    const before = await customRow();
    expect(await pay('evt_2', 'plink_test_1', 72_500)).toMatchObject({ status: 'already_paid' });
    expect(await customRow()).toEqual(before);
    expect(await events('pago')).toContain('Otro pago por un enlace ya cobrado: 725 €. Revísalo en Stripe.');
  });

  it('enlace que la base aún no conoce: unknown_link y el evento no se marca (Stripe lo reintenta)', async () => {
    expect(await pay('evt_x', 'plink_desconocido', 72_500)).toMatchObject({ status: 'unknown_link' });
    expect((await db.query(`select 1 from public.stripe_events where id = 'evt_x'`)).rows).toHaveLength(0);
  });

  it('cliente suprimido: el cobro se apunta sin romper y sin datos personales; la fase no cambia', async () => {
    await save(shop, 'senal', 72_500);
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    const r = await pay('evt_1', 'plink_test_1', 72_500);
    expect(r).toMatchObject({ status: 'recorded', moved: false });
    expect(await customRow()).toMatchObject({ stage: 'presupuesto', deposit_cents: 72_500 });
    const bodies = (await db.query<{ body: string }>('select body from public.custom_events where custom_id = $1', [custom])).rows.map((x) => x.body).join(' ');
    expect(bodies).not.toContain('cliente@correo.es');
  });

  it('solo pasa a «Aceptado · señal» desde «Presupuesto enviado»', async () => {
    await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [custom, 'briefing', null]);
    await save(shop, 'senal', 72_500);
    expect(await pay('evt_1', 'plink_test_1', 72_500)).toMatchObject({ status: 'recorded', moved: false });
    expect((await customRow()).stage).toBe('briefing');
  });

  it('pago final de un encargo entregado: lo apunta y pasa a «Cobrado» por la misma regla', async () => {
    await save(shop, 'senal', 72_500);
    await pay('evt_1', 'plink_test_1', 72_500);
    await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [custom, 'entregado', null]);
    await save(shop, 'final', 72_500, 'plink_test_f', 'https://buy.stripe.com/test_f');
    expect(await pay('evt_2', 'plink_test_f', 72_500)).toMatchObject({ status: 'recorded', kind: 'final', moved: true });
    const c = await customRow();
    expect(c.stage).toBe('cobrado');
    expect(c.paid_at).toBeTruthy();
    expect((await links(shop)).due).toBeNull();
  });

  it('pago final antes de entregar: queda cobrado (nada más que cobrar) sin cambiar de fase', async () => {
    await save(shop, 'senal', 72_500);
    await pay('evt_1', 'plink_test_1', 72_500);
    await one(shop, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [custom, 'produccion', null]);
    await save(shop, 'final', 72_500, 'plink_test_f', 'https://buy.stripe.com/test_f');
    expect(await pay('evt_2', 'plink_test_f', 72_500)).toMatchObject({ status: 'recorded', moved: false });
    expect(await customRow()).toMatchObject({ stage: 'produccion' });
    expect((await customRow()).paid_at).toBeTruthy();
    expect((await links(shop)).due).toBeNull();
  });
});

describe('el cobro no se pierde si el encargo no puede cambiar de fase', () => {
  it('sin precio (vaciaron el presupuesto con un enlace vigente): se apunta el cobro, no se mueve y queda «A revisar»', async () => {
    await save(shop, 'senal', 72_500);
    await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [custom, JSON.stringify({ quote_lines: [] })]);
    const r = await pay('evt_1', 'plink_test_1', 72_500);
    expect(r).toMatchObject({ status: 'recorded', moved: false, review: 'fase' });
    expect(await customRow()).toMatchObject({ stage: 'presupuesto', deposit_cents: 72_500 });
    expect((await customRow()).deposit_paid_at).toBeTruthy();
    expect((await links(shop)).links[0]).toMatchObject({ paid_cents: 72_500, review: 'fase' });
    expect(await events('pago')).toContain('Cobro apuntado, pero el encargo no ha podido pasar a «senal» (quote_required): revísalo y muévelo a mano.');
    expect((await db.query(`select 1 from public.stripe_events where id = 'evt_1'`)).rows).toHaveLength(1);
  });
});

describe('divisa del cobro (Adaptive Pricing de Stripe)', () => {
  it('cobro en otra divisa sin importe en euros: queda «a revisar» en el enlace, sin tocar la señal ni la fase', async () => {
    await save(shop, 'senal', 72_500);
    const r = await pay('evt_usd', 'plink_test_1', 78_000, { currency: 'usd', eur: null });
    expect(r).toMatchObject({ status: 'needs_review', custom_id: custom, kind: 'senal' });
    expect(await customRow()).toMatchObject({ stage: 'presupuesto', deposit_cents: null, deposit_paid_at: null });
    expect((await links(shop)).links[0]).toMatchObject({ active: false, paid_cents: null, paid_currency: 'usd', paid_amount: 78_000, review: 'divisa' });
    expect((await links(shop)).links[0]!.paid_at).toBeTruthy();
    expect(await events('pago')).toContain('Cobro por enlace en otra divisa (USD 780.00): revísalo en Stripe. No se ha apuntado la señal ni cambiado la fase.');
    expect(await events('fase')).not.toContain('Pasa a «senal»');
    expect(await audit('custom_payment_review')).toEqual([expect.objectContaining({ origin: 'trigger', target: custom,
      detail: expect.objectContaining({ review: { antes: null, despues: 'divisa' }, evento: 'evt_usd' }) })]);
    // Idempotente como siempre.
    expect(await pay('evt_usd', 'plink_test_1', 78_000, { currency: 'usd', eur: null })).toMatchObject({ status: 'duplicate' });
  });

  it('cobro convertido por Stripe (importe de origen en euros): se apunta el importe en euros', async () => {
    await save(shop, 'senal', 72_500);
    expect(await pay('evt_fx', 'plink_test_1', 78_000, { currency: 'usd', eur: 72_500 })).toMatchObject({ status: 'recorded', amount_cents: 72_500, moved: true });
    expect(await customRow()).toMatchObject({ stage: 'senal', deposit_cents: 72_500 });
    expect((await links(shop)).links[0]).toMatchObject({ paid_cents: 72_500, paid_currency: 'usd', paid_amount: 78_000, review: null });
  });
});

describe('importes en el historial', () => {
  it('como euros() del panel: punto de miles y coma decimal solo si hay céntimos', async () => {
    const q = async (c: number) => (await db.query<{ r: string }>('select private.euros_text($1) as r', [c])).rows[0]!.r;
    expect(await q(72_500)).toBe('725 €');
    expect(await q(145_000)).toBe('1.450 €');
    expect(await q(119_835)).toBe('1.198,35 €');
    expect(await q(123_456_789)).toBe('1.234.567,89 €');
    expect(await q(5)).toBe('0,05 €');
  });

  it('otra divisa, como moneyText() del panel', async () => {
    const q = async (c: string, a: number) => (await db.query<{ r: string }>('select private.money_text($1, $2) as r', [c, a])).rows[0]!.r;
    expect(await q('usd', 78_000)).toBe('USD 780.00');
    expect(await q('jpy', 12_000)).toBe('JPY 12000');
  });
});

describe('reembolsos de un cobro por enlace (hechos en el Dashboard de Stripe)', () => {
  const refund = async (event: string, refunds: { id: string; amount: number; status?: string; currency?: string }[], pi = 'pi_test_evt_1', type = 'refund.updated') =>
    (await as<{ r: Record<string, unknown> }>(db, 'service_role', 'select public.customs_refund_from_stripe($1, $2, $3, $4::jsonb) as r',
      [event, type, pi, JSON.stringify(refunds)]))[0]!.r;
  const paidLink = async () => { await save(shop, 'senal', 72_500); await pay('evt_1', 'plink_test_1', 72_500); };

  it('lo apunta en el encargo con el importe de Stripe, auditado, sin tocar la señal ni la fase', async () => {
    await paidLink();
    const before = await customRow();
    const r = await refund('evt_r1', [{ id: 're_1', amount: 20_000, status: 'succeeded' }]);
    expect(r).toMatchObject({ status: 'refund_seen', custom_id: custom, refunded_cents: 20_000, refunds: [{ id: 're_1', result: 'recorded' }] });
    expect(await customRow()).toEqual(before);
    expect((await links(shop)).links[0]).toMatchObject({ paid_cents: 72_500, refunded_cents: 20_000 });
    expect(await events('pago')).toContain('Reembolso en Stripe: 200 €. Revisa la señal y lo pendiente: el panel no los cambia solo.');
    expect(await audit('custom_refund')).toEqual([expect.objectContaining({ user_id: null, origin: 'trigger', target: custom,
      detail: expect.objectContaining({ refunded_cents: { antes: 0, despues: 20_000 }, evento: 'evt_r1' }) })]);
    expect((await db.query<{ custom_id: string }>(`select custom_id from public.stripe_events where id = 'evt_r1'`)).rows[0]!.custom_id).toBe(custom);
  });

  it('idempotente: el mismo evento, y el mismo reembolso por otro evento (charge.refunded), cuentan una vez', async () => {
    await paidLink();
    await refund('evt_r1', [{ id: 're_1', amount: 20_000, status: 'succeeded' }]);
    expect(await refund('evt_r1', [{ id: 're_1', amount: 20_000, status: 'succeeded' }])).toMatchObject({ status: 'duplicate' });
    expect(await refund('evt_r2', [{ id: 're_1', amount: 20_000 }], undefined, 'charge.refunded'))
      .toMatchObject({ status: 'refund_seen', refunded_cents: 20_000, refunds: [{ id: 're_1', result: 'duplicate' }] });
    expect((await links(shop)).links[0]).toMatchObject({ refunded_cents: 20_000 });
    expect((await events('pago')).filter((b) => b.startsWith('Reembolso en Stripe'))).toHaveLength(1);
  });

  it('en curso no cuenta; si luego sale bien, sí; si falla, queda para revisar y no cuenta', async () => {
    await paidLink();
    expect(await refund('evt_p', [{ id: 're_p', amount: 10_000, status: 'pending' }])).toMatchObject({ refunded_cents: 0, refunds: [{ result: 'pending' }] });
    expect(await refund('evt_s', [{ id: 're_p', amount: 10_000, status: 'succeeded' }])).toMatchObject({ refunded_cents: 10_000, refunds: [{ result: 'recorded' }] });
    // Un «pending» que llega tarde no deshace el reembolso hecho.
    expect(await refund('evt_p2', [{ id: 're_p', amount: 10_000, status: 'pending' }])).toMatchObject({ refunded_cents: 10_000, refunds: [{ result: 'duplicate' }] });
    expect(await refund('evt_f', [{ id: 're_p', amount: 10_000, status: 'failed' }], undefined, 'refund.failed'))
      .toMatchObject({ refunded_cents: 0, refunds: [{ result: 'failed' }] });
    expect(await events('pago')).toContain('Reembolso de 100 € fallido o cancelado en Stripe: revísalo en Stripe.');
    expect(await refund('evt_s2', [{ id: 're_p', amount: 10_000, status: 'succeeded' }])).toMatchObject({ refunded_cents: 0, refunds: [{ result: 'duplicate' }] });
  });

  it('datos raros: reembolso sin id o sin importe no se apunta (queda en el resultado)', async () => {
    await paidLink();
    expect(await refund('evt_bad', [{ id: '', amount: 100 }, { id: 're_x', amount: -1 }]))
      .toMatchObject({ refunded_cents: 0, refunds: [{ result: 'invalid_refund' }, { result: 'invalid_refund' }] });
  });

  it('pago desconocido: «unknown_payment» solo si hay algo esperando cobro, y dice qué (enlace vigente o pedido pendiente); si no, «ignored»', async () => {
    expect(await refund('evt_n1', [{ id: 're_n', amount: 100 }], 'pi_de_otro_sitio')).toEqual({ status: 'ignored' });
    await save(shop, 'senal', 72_500);
    expect(await refund('evt_n2', [{ id: 're_n', amount: 100 }], 'pi_de_otro_sitio')).toEqual({ status: 'unknown_payment', reason: 'live_link' });
    // Un pedido de la tienda esperando el cobro manda: el webhook le da el plazo largo de antes.
    const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_pendiente']);
    expect(await refund('evt_n3', [{ id: 're_n', amount: 100 }], 'pi_de_otro_sitio')).toEqual({ status: 'unknown_payment', reason: 'pending_order' });
    expect((await db.query(`select 1 from public.stripe_events where id in ('evt_n1', 'evt_n2', 'evt_n3')`)).rows).toHaveLength(0);
  });

  it('pedido pendiente sin enlaces vigentes: «unknown_payment» por «pending_order»', async () => {
    const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_pendiente']);
    expect(await refund('evt_n4', [{ id: 're_n', amount: 100 }], 'pi_de_otro_sitio')).toEqual({ status: 'unknown_payment', reason: 'pending_order' });
  });

  it('reembolso en otra divisa (Adaptive Pricing): queda a revisar, no se suma como euros a lo reembolsado', async () => {
    await save(shop, 'senal', 72_500);
    await pay('evt_1', 'plink_test_1', 78_000, { currency: 'usd', eur: 72_500 });
    const r = await refund('evt_usd', [{ id: 're_usd', amount: 78_000, status: 'succeeded', currency: 'usd' }]);
    expect(r).toMatchObject({ status: 'refund_seen', refunded_cents: 0, review: 'divisa', refunds: [{ id: 're_usd', result: 'needs_review' }] });
    expect((await links(shop)).links[0]).toMatchObject({ paid_cents: 72_500, refunded_cents: 0 });
    expect(await events('pago')).toContain('Reembolso en Stripe en otra divisa (USD 780.00): revísalo en Stripe. No se suma a lo reembolsado en euros.');
    expect((await events('pago')).some((b) => b.includes('780 €'))).toBe(false);
    expect(await audit('custom_refund')).toEqual([expect.objectContaining({ origin: 'trigger', target: custom,
      detail: expect.objectContaining({ evento: 'evt_usd', reembolsos: [{ id: 're_usd', result: 'needs_review', divisa: 'usd' }] }) })]);
    // Idempotente; y si luego falla, tampoco descuenta euros que nunca sumó.
    expect(await refund('evt_usd2', [{ id: 're_usd', amount: 78_000, status: 'succeeded', currency: 'usd' }]))
      .toMatchObject({ refunded_cents: 0, refunds: [{ result: 'duplicate' }] });
    expect(await refund('evt_eur', [{ id: 're_eur', amount: 10_000, status: 'succeeded', currency: 'eur' }])).toMatchObject({ refunded_cents: 10_000, review: null });
    expect(await refund('evt_usdf', [{ id: 're_usd', amount: 78_000, status: 'failed', currency: 'usd' }], undefined, 'refund.failed'))
      .toMatchObject({ refunded_cents: 10_000, refunds: [{ result: 'failed' }] });
    expect(await events('pago')).toContain('Reembolso de USD 780.00 fallido o cancelado en Stripe: revísalo en Stripe.');
    expect((await db.query<{ currency: string }>(`select currency from public.custom_refunds where stripe_refund_id = 're_usd'`)).rows[0]!.currency).toBe('usd');
  });

  it('cliente suprimido: el reembolso se apunta igual y sin datos personales', async () => {
    await paidLink();
    await one(owner, 'public.admin_crm_customer_forget($1::uuid)', [customer]);
    expect(await refund('evt_r1', [{ id: 're_1', amount: 72_500 }])).toMatchObject({ status: 'refund_seen', refunded_cents: 72_500 });
  });

  it('solo service_role; la tabla de reembolsos no se lee ni se escribe directamente', async () => {
    const r = (await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`select
      has_function_privilege('anon', 'public.customs_refund_from_stripe(text, text, text, jsonb)', 'execute') as anon,
      has_function_privilege('authenticated', 'public.customs_refund_from_stripe(text, text, text, jsonb)', 'execute') as auth,
      has_function_privilege('service_role', 'public.customs_refund_from_stripe(text, text, text, jsonb)', 'execute') as svc`)).rows[0]!;
    expect(r).toEqual({ anon: false, auth: false, svc: true });
    await expect(as(db, 'anon', 'select * from public.custom_refunds')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, 'select * from public.custom_refunds')).rejects.toThrow(/permission denied/);
    const rls = (await db.query<{ r: boolean }>(`select relrowsecurity as r from pg_class where oid = 'public.custom_refunds'::regclass`)).rows[0]!.r;
    expect(rls).toBe(true);
  });
});
