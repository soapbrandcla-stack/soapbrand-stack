/*
 * Finanzas contra Postgres real (PGlite con las migraciones): gastos (alta,
 * edición y borrado, con su registro antes/después), hechos del periodo para
 * la cuenta (pedidos con coste y reembolsos, customs con horas fichadas,
 * gastos), exportación auditada, método de pago desde el webhook de Stripe y
 * permisos: solo el dueño, con segundo factor; ninguna tabla se lee directamente.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { SEED } from '@/data/seed';
import { buildFinance, financeCsv, marginOfCustom, marginOfOrder, parsePeriod, type FinanceFacts } from '@/modules/finance/domain';
import { baseCents } from '@/modules/finance/margin';
import { addStaff, as, asUser, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Marta');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal?: string) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const audit = async (action: string) => (await db.query<{ user_id: string | null; origin: string; target: string | null; detail: Record<string, unknown> }>(
  'select user_id, origin, target, detail from private.audit where action = $1 order by id', [action])).rows;

const madridDay = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() + offsetDays * 86_400_000));
const TODAY = madridDay();
const RANGE = [madridDay(-40), madridDay(2)];

const EXPENSE = { spent_on: TODAY, concept: 'Alquiler del estudio', category: 'estudio', total_cents: 24200, vat_cents: 4200, supplier: null, fixed: true };
const saveExpense = (user: string, id: string | null, data: object, aal?: string) =>
  one<string>(user, 'public.admin_expense_save($1::uuid, $2::jsonb)', [id, JSON.stringify(data)], aal);
const facts = (user: string, from = RANGE[0], to = RANGE[1]) => one<FinanceFacts>(user, 'public.admin_finance($1::date, $2::date)', [from, to]);

const gorro = SEED.products.find((p) => p.slug === 'gorro-espuma')!;

async function paidOrder(session = 'cs_1', pi = 'pi_1') {
  const o = await createOrder(db, [{ variant_id: variantId('gorro-espuma', 'ÚNICA'), quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, session]);
  await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', [`evt_${session}`, session, o.total_cents, pi]);
  return o;
}

async function paidCustom() {
  const id = await one<string>(shop, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'gira@ejemplo.es', name: 'Management', title: 'Gira' })]);
  await one(shop, 'public.admin_crm_custom_save($1::uuid, $2::jsonb)', [id, JSON.stringify({
    quote_lines: [{ concept: 'Confección', cents: 160000 }],
    items: [{ name: 'Pañuelo', status: 'cola', hours_planned: 4, hours_real: 2, material_cents: 2500 },
      { name: 'Camiseta', status: 'cola', hours_planned: 5, hours_real: 1.5, material_cents: 3000 }],
  })]);
  // 30 minutos fichados en una orden del encargo sin pieza: cuentan como horas reales del custom.
  const wo = await one<{ id: string }>(workshop, 'public.admin_work_order_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ origin: 'custom', custom_id: id, quantity: 1 })]);
  await one(workshop, 'public.admin_time_log($1::uuid, $2, $3::int, $4, $5::timestamptz)', [wo.id, 'add', 30, null, null]);
  await one(owner, 'public.admin_crm_custom_move($1::uuid, $2, $3)', [id, 'cobrado', null]);
  return id;
}

describe('gastos', () => {
  it('alta, edición y borrado (solo el dueño), cada uno en el registro con el antes y el después', async () => {
    const id = await saveExpense(owner, null, EXPENSE);
    let list = await one<{ id: string; concept: string; total_cents: number; vat_cents: number; fixed: boolean; category: string }[]>(owner, 'public.admin_expenses($1::date, $2::date)', RANGE);
    expect(list).toEqual([expect.objectContaining({ id, concept: 'Alquiler del estudio', total_cents: 24200, vat_cents: 4200, fixed: true, category: 'estudio' })]);
    const created = await audit('expense_create');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ user_id: owner, origin: 'panel', target: id });
    expect(created[0]!.detail.total_cents).toEqual({ antes: null, despues: 24200 });

    expect(await saveExpense(owner, id, { ...EXPENSE, total_cents: 30250, vat_cents: 5250, supplier: 'Inmobiliaria' })).toBe(id);
    const edited = (await audit('expense_save'))[0]!;
    expect(edited.detail).toMatchObject({ total_cents: { antes: 24200, despues: 30250 }, vat_cents: { antes: 4200, despues: 5250 }, supplier: { antes: null, despues: 'Inmobiliaria' } });
    expect(edited.detail).not.toHaveProperty('concept');

    await one(owner, 'public.admin_expense_delete($1::uuid)', [id]);
    list = await one(owner, 'public.admin_expenses($1::date, $2::date)', RANGE);
    expect(list).toEqual([]);
    const deleted = (await audit('expense_delete'))[0]!;
    expect(deleted).toMatchObject({ user_id: owner, target: id });
    expect(deleted.detail).toMatchObject({ total_cents: { antes: 30250, despues: null }, concept: { antes: 'Alquiler del estudio', despues: null } });
  });

  it('valida en la base: concepto, categoría cerrada (sin «bizum»), importe, IVA ≤ total, fecha razonable', async () => {
    for (const bad of [{ concept: '' }, { category: 'bizum' }, { total_cents: 0 }, { total_cents: -5 }, { vat_cents: 30000 }, { vat_cents: -1 },
      { spent_on: '1999-12-31' }, { spent_on: madridDay(400) }, { spent_on: '2026-02-31' }, { supplier: 'x'.repeat(121) }, { concept: 'x'.repeat(161) }]) {
      await expect(saveExpense(owner, null, { ...EXPENSE, ...bad }), JSON.stringify(bad)).rejects.toThrow(/invalid_expense/);
    }
    await expect(one(owner, 'public.admin_expense_save(null, $1::jsonb)', ['"texto"'])).rejects.toThrow(/invalid_expense/);
    await expect(saveExpense(owner, randomUUID(), EXPENSE)).rejects.toThrow(/unknown_expense/);
    await expect(one(owner, 'public.admin_expense_delete($1::uuid)', [randomUUID()])).rejects.toThrow(/unknown_expense/);
    expect(await audit('expense_create')).toHaveLength(0);
  });

  it('periodo: fechas en orden y como mucho ~2 años', async () => {
    await expect(facts(owner, TODAY, TODAY)).rejects.toThrow(/invalid_period/);
    await expect(facts(owner, '2024-01-01', '2026-12-31')).rejects.toThrow(/invalid_period/);
    await expect(one(owner, 'public.admin_finance(null, null)')).rejects.toThrow(/invalid_period/);
  });
});

describe('hechos del periodo → cuenta', () => {
  it('pedido cobrado con coste y reembolso parcial, custom con horas fichadas y gastos; lo de fuera del periodo no entra', async () => {
    await db.query('insert into public.product_costs (product_id, materials_cents, minutes, packaging_cents) values ($1, 900, 45, 150)', [gorro.id]);
    const o = await paidOrder();
    const row = (await db.query<{ id: string; paid_amount_cents: number }>('select id, paid_amount_cents from public.orders where id = $1', [o.order_id])).rows[0]!;
    await one(owner, 'public.admin_order_refund_record($1::uuid, $2::int, $3)', [row.id, 500, 're_parcial']);
    await paidCustom();
    await saveExpense(owner, null, EXPENSE);
    await saveExpense(owner, null, { ...EXPENSE, spent_on: madridDay(-60), concept: 'Viejo' });

    const f = await facts(owner);
    expect(f.rate_cents).toBe(1200);
    expect(f.orders).toHaveLength(1);
    expect(f.orders[0]).toMatchObject({ number: o.number, paid_on: TODAY, paid_cents: row.paid_amount_cents, refunded_cents: 500, method: null,
      lines: [{ quantity: 1, line_cents: o.items_cents, drop: { slug: 'first-signal', name: 'FIRST SIGNAL' }, cost: { materials_cents: 900, minutes: 45, packaging_cents: 150 } }] });
    // Horas reales: 2 h + 1,5 h de las piezas + 30 min fichados sin pieza.
    expect(f.customs).toEqual([expect.objectContaining({ paid_on: TODAY, quote_cents: 160000, material_cents: 5500, minutes: 240 })]);
    expect(f.expenses.map((e) => e.concept)).toEqual(['Alquiler del estudio']);
    // Sin datos personales en los hechos.
    expect(JSON.stringify(f)).not.toMatch(/ana@example\.com|Ana Pompa|gira@ejemplo/);

    const p = parsePeriod('mes', TODAY.slice(0, 7), TODAY);
    const v = buildFinance({ ...f, orders: f.orders, customs: f.customs, expenses: f.expenses }, { ...p, from: RANGE[0]!, to: RANGE[1]! });
    const om = marginOfOrder(f.orders[0]!, 1200), cm = marginOfCustom(f.customs[0]!, 1200);
    // El envío que paga el cliente (4,90 €) no es ingreso del margen; la cuenta sí lo lleva en las ventas.
    expect(f.orders[0]!.shipping_cents).toBe(490);
    expect(om.revenueCents).toBe(baseCents(row.paid_amount_cents - 500 - 490));
    expect(om.revenueCents + om.shippingChargedCents).toBe(baseCents(row.paid_amount_cents - 500));
    expect(v.kpis.revenueCents).toBe(om.revenueCents + om.shippingChargedCents + cm.revenueCents);
    expect(v.labour.minutes).toBe(45 + 240);
    expect(v.channels.find((c) => c.key === 'customs')!.revenueCents).toBe(baseCents(160000));
    expect(v.collections.map((c) => c.name)).toEqual(['FIRST SIGNAL']);
  });

  it('un pedido sin cobrar, caducado o cancelado no cuenta; uno reembolsado entero sí (con 0 € y su comisión)', async () => {
    const pending = await createOrder(db, [{ variant_id: variantId('tee-pompa-repeat', 'M'), quantity: 1 }]);
    const o = await paidOrder();
    const paid = (await db.query<{ paid_amount_cents: number }>('select paid_amount_cents from public.orders where id = $1', [o.order_id])).rows[0]!.paid_amount_cents;
    await one(owner, 'public.admin_order_refund_record($1::uuid, $2::int, $3)', [o.order_id, paid, 're_total']);
    const f = await facts(owner);
    expect(f.orders.map((x) => x.number)).toEqual([o.number]);
    expect(f.orders[0]).toMatchObject({ refunded_cents: paid });
    expect(f.orders.some((x) => x.id === pending.order_id)).toBe(false);
  });
});

describe('exportar para la gestoría', () => {
  it('devuelve los hechos del periodo y queda en el registro (quién, qué periodo y cuántas filas; sin importes)', async () => {
    await paidOrder();
    await saveExpense(owner, null, EXPENSE);
    const f = await one<FinanceFacts>(owner, 'public.admin_finance_export($1::date, $2::date)', RANGE);
    expect(f.orders).toHaveLength(1);
    expect(f.expenses).toHaveLength(1);
    const csv = financeCsv(f, { from: RANGE[0]!, to: RANGE[1]! });
    expect(csv).toContain('Alquiler del estudio');
    const a = await audit('finance_export');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ user_id: owner, origin: 'panel', detail: { desde: RANGE[0], hasta: RANGE[1], pedidos: 1, customs: 0, gastos: 1 } });
  });
});

describe('método de pago desde Stripe (charge.succeeded)', () => {
  const method = (event: string, pi: string, m: string) =>
    as<{ r: { status: string } }>(db, 'service_role', 'select public.orders_payment_method_from_stripe($1, $2, $3) as r', [event, pi, m]).then((r) => r[0]!.r);
  const orderMethod = async (pi: string) =>
    (await db.query<{ payment_method: string | null }>('select payment_method from public.orders where stripe_payment_intent = $1', [pi])).rows[0]?.payment_method;
  const waiting = async () => (await db.query<{ payment_intent: string; method: string }>('select payment_intent, method from public.stripe_charge_methods order by 1')).rows;
  const processed = async (id: string) => (await db.query('select 1 from public.stripe_events where id = $1', [id])).rows.length === 1;

  it('sesión antes que el cargo: guarda tarjeta, Link o PayPal en el pedido, una vez por evento; el panel lo ve', async () => {
    const o = await paidOrder('cs_m', 'pi_m');
    expect(await method('evt_ch_1', 'pi_m', 'card')).toMatchObject({ status: 'method_saved', order_id: o.order_id });
    expect(await method('evt_ch_1', 'pi_m', 'paypal')).toMatchObject({ status: 'duplicate' });
    expect(await waiting()).toEqual([]);
    const d = await one<{ payment_method: string }>(owner, 'public.admin_order($1::bigint)', [o.number]);
    expect(d.payment_method).toBe('card');
    const list = await one<{ orders: { number: number; payment_method: string | null }[] }>(shop, 'public.admin_orders(null, null)');
    expect(list.orders.find((x) => x.number === o.number)!.payment_method).toBe('card');
    expect((await facts(owner)).orders[0]!.method).toBe('card');
    expect(await audit('order_payment_method')).toEqual([expect.objectContaining({ origin: 'trigger', target: o.order_id,
      detail: { payment_method: { antes: null, despues: 'card' } } })]);
  });

  it('cargo antes que la sesión (lo normal): se marca como procesado sin error y el método llega al pedido al confirmarse el pago', async () => {
    expect(await method('evt_ch_2', 'pi_pronto', 'paypal')).toMatchObject({ status: 'deferred' });
    expect(await processed('evt_ch_2')).toBe(true);
    expect(await waiting()).toEqual([{ payment_intent: 'pi_pronto', method: 'paypal' }]);
    const o = await paidOrder('cs_pronto', 'pi_pronto');
    expect(await orderMethod('pi_pronto')).toBe('paypal');
    expect(await waiting()).toEqual([]);
    expect(await audit('order_payment_method')).toEqual([expect.objectContaining({ origin: 'trigger', target: o.order_id,
      detail: { payment_method: { antes: null, despues: 'paypal' } } })]);
    // El reintento del mismo evento no cambia nada.
    expect(await method('evt_ch_2', 'pi_pronto', 'paypal')).toMatchObject({ status: 'duplicate' });
    expect(await audit('order_payment_method')).toHaveLength(1);
  });

  it('cargo que no es de la tienda (enlace de pago, Dashboard): sin error, no toca ningún pedido; solo queda el id del pago y el método', async () => {
    const o = await paidOrder('cs_t', 'pi_tienda');
    expect(await method('evt_ch_4', 'pi_ajeno', 'card')).toMatchObject({ status: 'deferred' });
    expect(await processed('evt_ch_4')).toBe(true);
    expect(await orderMethod('pi_tienda')).toBeNull();
    expect(await waiting()).toEqual([{ payment_intent: 'pi_ajeno', method: 'card' }]);
    expect(await audit('order_payment_method')).toEqual([]);
    const cols = (await db.query<{ c: string }>(`select column_name as c from information_schema.columns
      where table_schema = 'public' and table_name = 'stripe_charge_methods' order by ordinal_position`)).rows.map((r) => r.c);
    expect(cols).toEqual(['payment_intent', 'method', 'event_id', 'created_at']);
    expect(o.order_id).toBeTruthy();
  });

  it('un método raro no se guarda ni se espera', async () => {
    await paidOrder('cs_x', 'pi_x');
    expect(await method('evt_ch_3', 'pi_x', 'bizum')).toMatchObject({ status: 'ignored' });
    expect(await method('evt_ch_5', 'pi_y', 'sepa_debit')).toMatchObject({ status: 'ignored' });
    expect(await orderMethod('pi_x')).toBeNull();
    expect(await waiting()).toEqual([]);
  });

  it('solo la clave de servicio; la tabla de espera no se lee ni se escribe directamente (RLS y sin permisos)', async () => {
    await expect(as(db, 'anon', `select public.orders_payment_method_from_stripe('e', 'p', 'card')`)).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, `select public.orders_payment_method_from_stripe('e', 'p', 'card')`)).rejects.toThrow(/permission denied/);
    await method('evt_ch_6', 'pi_z', 'card');
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, 'select * from public.stripe_charge_methods'), role).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `insert into public.stripe_charge_methods (payment_intent, method, event_id) values ('pi', 'card', 'e')`), role).rejects.toThrow(/permission denied/);
    }
    await expect(asUser(db, owner, 'select * from public.stripe_charge_methods')).rejects.toThrow(/permission denied/);
    const rls = (await db.query<{ r: boolean }>(`select relrowsecurity as r from pg_class where oid = 'public.stripe_charge_methods'::regclass`)).rows[0]!.r;
    expect(rls).toBe(true);
  });
});

describe('permisos de Finanzas', () => {
  const CALLS: [string, unknown[]][] = [
    ['public.admin_finance($1::date, $2::date)', RANGE], ['public.admin_expenses($1::date, $2::date)', RANGE],
    ['public.admin_finance_export($1::date, $2::date)', RANGE], ['public.admin_expense_save(null, $1::jsonb)', [JSON.stringify(EXPENSE)]],
    ['public.admin_expense_delete($1::uuid)', [randomUUID()]],
  ];

  it('tienda y taller: todas fallan (Finanzas es solo del dueño)', async () => {
    for (const who of [shop, workshop]) for (const [sql, params] of CALLS) {
      await expect(one(who, sql, params), `${who} ${sql}`).rejects.toThrow(/forbidden/);
    }
    expect(await audit('expense_create')).toHaveLength(0);
    expect(await audit('finance_export')).toHaveLength(0);
  });

  it('dueño sin segundo factor: todas fallan', async () => {
    for (const [sql, params] of CALLS) await expect(one(owner, sql, params, 'aal1'), sql).rejects.toThrow(/forbidden/);
  });

  it('anónimo: ni siquiera puede ejecutarlas', async () => {
    for (const [sql, params] of CALLS) await expect(as(db, 'anon', `select ${sql}`, params), sql).rejects.toThrow(/permission denied/);
  });

  it('la tabla de gastos no se lee ni se escribe directamente (RLS y sin permisos)', async () => {
    await saveExpense(owner, null, EXPENSE);
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, 'select * from public.expenses'), role).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `insert into public.expenses (spent_on, concept, category, total_cents) values (current_date, 'x', 'otros', 1)`), role).rejects.toThrow(/permission denied/);
    }
    await expect(asUser(db, owner, 'select * from public.expenses')).rejects.toThrow(/permission denied/);
    const rls = (await db.query<{ r: boolean }>(`select relrowsecurity as r from pg_class where oid = 'public.expenses'::regclass`)).rows[0]!.r;
    expect(rls).toBe(true);
  });
});
