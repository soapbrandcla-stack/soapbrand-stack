/*
 * De punta a punta sin red: un evento firmado de Stripe (modo test) entra por el webhook,
 * la base (PGlite con la migración real) cobra la pieza y la pieza sale del Market y pasa al Archivo.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import type { PGlite } from '@electric-sql/pglite';
import { handleEvent, verifyEvent } from '@/modules/payments/webhook';
import { archiveItems, marketItems } from '@/modules/catalog/market';
import { seedData } from '@/modules/catalog/seed-source';
import { CatalogView } from '@/modules/catalog/view';
import { as, availableOf, createOrder, freshDb, stockOf, variantId } from './pg';

const SECRET = 'whsec_test_only'; // secreto de juguete: no es una clave real
const SLUG = 'gorro-espuma';
const VARIANT = variantId(SLUG, 'ÚNICA');

let db: PGlite;
beforeEach(async () => {
  db = await freshDb();
  // Para la prueba la convertimos en pieza única (1 unidad). La semilla no cambia.
  await db.query('update public.variants set stock = 1 where id = $1', [VARIANT]);
});

/** El catálogo como lo vería la web: la semilla con el stock y el disponible que dice la base. */
async function view(): Promise<CatalogView> {
  const data = seedData();
  const rows = await as<{ variant_id: string; available: number }>(db, 'anon', 'select variant_id, available from public.catalog_variants');
  const live = new Map(rows.map((r) => [r.variant_id, Number(r.available)]));
  data.variants = data.variants.map((v) => ({ ...v, stock: v.id === VARIANT ? 1 : v.stock, available: live.get(v.id) ?? 0 }));
  return new CatalogView(data);
}

function signed(event: object): { body: string; signature: string } {
  const body = JSON.stringify(event);
  return { body, signature: Stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

/** Lo mismo que hace la ruta del webhook con Supabase: llamar a la función con argumentos con nombre. */
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const names = Object.keys(args).map((n, i) => n + ' => $' + (i + 1));
  const sql = 'select public.' + fn + '(' + names.join(', ') + ') as r';
  return (await as<{ r: unknown }>(db, 'service_role', sql, Object.values(args)))[0]!.r;
};

async function paidEvent(id: string, session: string) {
  const order = await createOrder(db, [{ variant_id: VARIANT, quantity: 1 }]);
  await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [order.order_id, session]);
  return signed({
    id, object: 'event', type: 'checkout.session.completed',
    data: { object: { id: session, object: 'checkout.session', payment_status: 'paid', amount_total: order.total_cents, payment_intent: 'pi_' + id } },
  });
}

describe('webhook de Stripe → Market', () => {
  it('pago completado: la pieza única se vende, sale del Market y pasa al Archivo como VENDIDA', async () => {
    const before = await view();
    expect(marketItems(before).find((m) => m.product.slug === SLUG)?.label).toBe('1/1');

    const { body, signature } = await paidEvent('evt_test_unica', 'cs_test_unica');
    const result = await handleEvent(verifyEvent(body, signature, SECRET), rpc);
    expect(result).toMatchObject({ handled: true, result: { status: 'paid' } });
    expect(await availableOf(db, VARIANT)).toBe(0);

    const after = await view();
    expect(marketItems(after).map((m) => m.product.slug)).not.toContain(SLUG);
    expect(archiveItems(after).find((m) => m.product.slug === SLUG)).toMatchObject({ left: 0, label: 'VENDIDA' });
  });

  it('el mismo evento repetido no vende dos veces', async () => {
    const { body, signature } = await paidEvent('evt_test_rep', 'cs_test_rep');
    await handleEvent(verifyEvent(body, signature, SECRET), rpc);
    const again = await handleEvent(verifyEvent(body, signature, SECRET), rpc);
    expect(again).toMatchObject({ handled: true, result: { status: 'duplicate' } });
    expect(await stockOf(db, VARIANT)).toBe(0);
  });

  it('un evento con firma de otro secreto se rechaza y la pieza sigue a la venta', async () => {
    const body = JSON.stringify({ id: 'evt_falso', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_x', payment_status: 'paid' } } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret: 'whsec_de_otro' });
    expect(() => verifyEvent(body, signature, SECRET)).toThrow();
    expect(await availableOf(db, VARIANT)).toBe(1);
  });
});
