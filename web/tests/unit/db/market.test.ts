/*
 * Market y Pieza contra Postgres real (PGlite con las migraciones): roles,
 * alta y edición de piezas, publicar/despublicar (la tienda solo ve lo
 * publicado), tallas, ajustes de stock con motivo, fotos, KPIs (los mismos que
 * marketKpis en TS) y la regla de la Fase 1: lo agotado sale del Market y pasa al Archivo.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { archiveItems, marketItems } from '@/modules/catalog/market';
import { catalogFromRows } from '@/modules/catalog/supabase-source';
import { CatalogView } from '@/modules/catalog/view';
import { marketKpis, pieceState, type MarketList, type PieceForm } from '@/modules/market/domain';
import { addStaff, as, asUser, createOrder, freshDb, stockOf, variantId } from './pg';
import { SEED } from '@/data/seed';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Taller');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal = 'aal2') =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;

const DROP1 = SEED.drops[0]!.id, ART = SEED.artworks[0]!.id, HOODIE = SEED.supports[0]!.id, LAMINA = SEED.supports[3]!.id;
const piece = (o: Record<string, unknown> = {}) => ({
  slug: 'hoodie-organic-fusion', name: 'Hoodie Organic Fusion', drop_id: DROP1, artwork_id: ART, support_id: HOODIE,
  edition: 'limitada', edition_size: 12, description: 'Tres semanas cosiendo esto.', care: 'Algodón · lavar a 30 °C del revés', ...o,
});
const save = (user: string, id: string | null, data: object) => one<{ id: string; slug: string }>(user, 'public.admin_product_save($1::uuid, $2::jsonb)', [id, JSON.stringify(data)]);
const addVariant = (user: string, product: string, data: object) => one<string>(user, 'public.admin_variant_save($1::uuid, null, $2::jsonb)', [product, JSON.stringify(data)]);
const adjust = (user: string, variant: string, mode: string, value: number, reason = 'Recuento del taller') =>
  one<number>(user, 'public.admin_stock_adjust($1::uuid, $2, $3::int, $4)', [variant, mode, value, reason]);
const market = (user: string) => one<MarketList>(user, 'public.admin_market()');
const detail = (user: string, slug: string) => one<PieceForm | null>(user, 'public.admin_product($1)', [slug]);
const audit = async (action: string) => (await db.query<{ user_id: string | null; target: string; detail: Record<string, unknown> }>(
  'select user_id, target, detail from private.audit where action = $1 order by id', [action])).rows;
/** URL pública de una foto de la pieza en el bucket (como la sube el servidor: <pieza>/<uuid>.webp). */
const IMG = (product: string, name: string = randomUUID()) => `https://abc.supabase.co/storage/v1/object/public/productos/${product}/${name}.webp`;
const ADD_IMG = 'public.admin_product_image_add($1::uuid, $2, $3, $4::int, $5::int)';
const addImg = (user: string, product: string, url: string, alt: string, w = 1920, h = 2400) => one<string>(user, ADD_IMG, [product, url, alt, w, h]);

/** Una pieza nueva con una talla M (stock 3), lista para publicar. */
async function draftWithSize(user = shop) {
  const { id } = await save(user, null, piece());
  const v = await addVariant(user, id, { options: { talla: 'M' }, sku: 'OF-HOO-M', price_cents: 12400, stock: 3 });
  return { id, v };
}

async function storeView() {
  const read = async (t: string, cols = '*') => as(db, 'anon', `select ${cols} from public.${t}`);
  const rows = {
    drops: await read('drops'), artworks: await read('artworks'), supports: await read('supports'), products: await read('products'),
    variants: await read('variants'), catalog: await read('catalog_variants', 'variant_id, available'), images: await read('product_images'),
  };
  return new CatalogView(catalogFromRows(rows));
}

describe('roles: solo dueño y tienda', () => {
  const FNS: [string, string, unknown[]][] = [
    ['admin_market', 'public.admin_market()', []],
    ['admin_product', 'public.admin_product($1)', ['gorro-espuma']],
    ['admin_product_save', 'public.admin_product_save(null, $1::jsonb)', [JSON.stringify(piece())]],
    ['admin_product_publish', 'public.admin_product_publish($1::uuid)', [SEED.products[0]!.id]],
    ['admin_product_unpublish', 'public.admin_product_unpublish($1::uuid)', [SEED.products[0]!.id]],
    ['admin_variant_save', `public.admin_variant_save($1::uuid, null, '{}'::jsonb)`, [SEED.products[0]!.id]],
    ['admin_stock_adjust', `public.admin_stock_adjust($1::uuid, 'delta', 1, 'Recuento')`, [SEED.variants[0]!.id]],
    ['admin_product_image_add', ADD_IMG, [SEED.products[0]!.id, IMG(SEED.products[0]!.id), 'Delante', 1920, 2400]],
    ['admin_product_image_remove', 'public.admin_product_image_remove($1::uuid)', [randomUUID()]],
    ['admin_product_image_reorder', 'public.admin_product_image_reorder($1::uuid, $2::uuid[])', [SEED.products[0]!.id, []]],
  ];
  for (const [name, call, params] of FNS) {
    it(`${name}: taller, dueño sin segundo factor y alguien de fuera fallan con forbidden`, async () => {
      const stranger = randomUUID();
      await db.query('insert into auth.users (id, email) values ($1, $2)', [stranger, 'x@correo.es']);
      await expect(one(workshop, call, params), 'taller').rejects.toThrow(/forbidden/);
      await expect(one(owner, call, params, 'aal1'), 'aal1').rejects.toThrow(/forbidden/);
      await expect(one(stranger, call, params), 'fuera').rejects.toThrow(/forbidden/);
      await expect(as(db, 'anon', `select ${call}`, params), 'anon').rejects.toThrow(/permission denied/);
    });
  }

  it('dueño y tienda leen el Market con las piezas de la semilla, publicadas', async () => {
    for (const u of [owner, shop]) {
      const m = await market(u);
      expect(m.pieces).toHaveLength(SEED.products.length);
      expect(m.pieces.every((p) => p.status === 'published')).toBe(true);
      expect(m.drops.map((d) => d.slug)).toContain('first-signal');
      expect(m.rate_cents).toBe(1200);
    }
  });
});

describe('ficha de pieza', () => {
  it('alta en borrador, con su registro; la ficha trae tallas, fotos y movimientos', async () => {
    const { id, v } = await draftWithSize();
    const d = (await detail(shop, 'hoodie-organic-fusion'))!;
    expect(d.piece).toMatchObject({ id, status: 'draft', edition: 'limitada', edition_size: 12, show_left: true, cost: null, images: [] });
    expect(d.piece!.variants).toEqual([expect.objectContaining({ id: v, sku: 'OF-HOO-M', label: 'M', stock: 3, held: 0, sold: 0, price_cents: 12400 })]);
    expect(d.piece!.movements).toEqual([expect.objectContaining({ sku: 'OF-HOO-M', delta: 3, stock_after: 3, reason: 'Alta de talla', actor: 'Tienda' })]);
    const [log] = await audit('product_create');
    expect(log).toMatchObject({ user_id: shop, target: id });
    expect(log!.detail.name).toEqual({ antes: null, despues: 'Hoodie Organic Fusion' });
    expect(await detail(shop, 'no-existe')).toBeNull();
    expect((await one<PieceForm>(shop, 'public.admin_product(null)')).piece).toBeNull();
  });

  it('valida slug, nombre, textos, tirada, referencias y coste', async () => {
    const bad: [object, RegExp][] = [
      [piece({ slug: 'Con Espacios' }), /invalid_slug/], [piece({ slug: 'ab' }), /invalid_slug/], [piece({ slug: '-x-' }), /invalid_slug/],
      [piece({ name: '  ' }), /invalid_name/], [piece({ name: 'x'.repeat(121) }), /invalid_name/],
      [piece({ description: 'x'.repeat(2001) }), /text_too_long/], [piece({ care: 'x'.repeat(501) }), /text_too_long/],
      [piece({ edition: null }), /invalid_edition/], [piece({ edition: 'mucha' }), /invalid_edition/], [piece({ edition_size: 0 }), /invalid_edition/],
      [piece({ drop_id: randomUUID() }), /invalid_reference/], [piece({ support_id: 'no' }), /invalid_product/],
      [piece({ cost: { materials_cents: -1, minutes: 0, packaging_cents: 0 } }), /invalid_cost/],
      [piece({ cost: { materials_cents: 100, minutes: 1.5, packaging_cents: 0 } }), /invalid_cost/],
      [piece({ slug: 'gorro-espuma' }), /slug_taken/],
      // Un valor que no es sí/no da su error, no un «error» genérico de Postgres.
      [piece({ show_left: 'quizá' }), /invalid_product/], [piece({ show_left: 1 }), /invalid_product/],
    ];
    for (const [data, err] of bad) await expect(save(shop, null, data), JSON.stringify(data).slice(0, 80)).rejects.toThrow(err);
    // Pieza única: siempre 1 unidad, diga lo que diga el formulario.
    const u = await save(shop, null, piece({ slug: 'panuelo-unico', edition: 'unica', edition_size: 40 }));
    expect((await detail(shop, u.slug))!.piece!.edition_size).toBe(1);
  });

  it('edición: coste, cambio de slug solo en borrador y soporte fijo con tallas', async () => {
    const { id } = await draftWithSize();
    await save(owner, id, piece({ slug: 'hoodie-of', cost: { materials_cents: 2100, minutes: 150, packaging_cents: 250 } }));
    const d = (await detail(owner, 'hoodie-of'))!.piece!;
    expect(d.cost).toEqual({ materials_cents: 2100, minutes: 150, packaging_cents: 250 });
    const [log] = await audit('product_save');
    expect(log!.detail).toMatchObject({ slug: { antes: 'hoodie-organic-fusion', despues: 'hoodie-of' }, materials_cents: { antes: null, despues: 2100 } });
    await expect(save(owner, id, piece({ slug: 'hoodie-of', support_id: LAMINA })), 'soporte').rejects.toThrow(/support_locked/);
    await one(owner, 'public.admin_product_publish($1::uuid)', [id]);
    await expect(save(owner, id, piece({ slug: 'otra-url' }))).rejects.toThrow(/slug_locked/);
    // Quitar el coste: «Sin coste».
    await save(owner, id, piece({ slug: 'hoodie-of', cost: null }));
    expect((await detail(owner, 'hoodie-of'))!.piece!.cost).toBeNull();
    await expect(save(owner, randomUUID(), piece({ slug: 'nueva-x' }))).rejects.toThrow(/unknown_product/);
  });

  it('las unidades de la edición no bajan de lo que ya hay (stock + vendidas)', async () => {
    const { id } = await draftWithSize();
    await expect(save(shop, id, piece({ edition_size: 2 }))).rejects.toThrow(/edition_exceeded/);
    await expect(save(shop, id, piece({ edition: 'unica' }))).rejects.toThrow(/edition_exceeded/);
    await save(shop, id, piece({ edition_size: 3 }));
  });
});

describe('publicar: la tienda solo ve lo publicado', () => {
  it('un borrador no sale en la tienda ni se puede comprar; publicado sí; despublicado deja de salir', async () => {
    const { id, v } = await draftWithSize();
    await addImg(shop, id, IMG(id), 'Hoodie gris, delante');
    const visible = async () => ({
      product: (await as(db, 'anon', 'select 1 from public.products where id = $1', [id])).length,
      variant: (await as(db, 'anon', 'select 1 from public.variants where id = $1', [v])).length,
      catalog: (await as(db, 'anon', 'select 1 from public.catalog_variants where variant_id = $1', [v])).length,
      image: (await as(db, 'anon', 'select 1 from public.product_images where product_id = $1', [id])).length,
    });
    expect(await visible()).toEqual({ product: 0, variant: 0, catalog: 0, image: 0 });
    await expect(createOrder(db, [{ variant_id: v, quantity: 1 }])).rejects.toThrow(/unavailable_variant/);

    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    expect(await visible()).toEqual({ product: 1, variant: 1, catalog: 1, image: 1 });
    expect((await storeView()).productBySlug('hoodie-organic-fusion')).not.toBeNull();
    const o = await createOrder(db, [{ variant_id: v, quantity: 1 }]);
    expect(o.status).toBe('pending');

    await one(shop, 'public.admin_product_unpublish($1::uuid)', [id]);
    expect(await visible()).toEqual({ product: 0, variant: 0, catalog: 0, image: 0 });
    await expect(createOrder(db, [{ variant_id: v, quantity: 1 }])).rejects.toThrow(/unavailable_variant/);
    expect((await storeView()).productBySlug('hoodie-organic-fusion')).toBeNull();
    expect((await audit('product_publish'))[0]!.detail.status).toEqual({ antes: 'draft', despues: 'published' });
    expect((await audit('product_unpublish'))[0]!.detail.status).toEqual({ antes: 'published', despues: 'hidden' });
    // Volver a publicar una despublicada.
    await one(owner, 'public.admin_product_publish($1::uuid)', [id]);
    expect((await visible()).product).toBe(1);
  });

  it('no se publica sin stock: en el Archivo saldría «VENDIDA» sin haber vendido nada', async () => {
    const { id } = await save(shop, null, piece());
    const m = await addVariant(shop, id, { options: { talla: 'M' }, sku: 'OF-HOO-M', price_cents: 12400 });
    await expect(one(shop, 'public.admin_product_publish($1::uuid)', [id])).rejects.toThrow(/publish_no_stock/);
    // El stock de una talla desactivada no cuenta.
    await addVariant(shop, id, { options: { talla: 'L' }, sku: 'OF-HOO-L', price_cents: 12400, stock: 2, active: false });
    await expect(one(shop, 'public.admin_product_publish($1::uuid)', [id])).rejects.toThrow(/publish_no_stock/);
    expect((await as(db, 'anon', 'select 1 from public.products where id = $1', [id]))).toHaveLength(0);
    expect(archiveItems(await storeView()).some((x) => x.product.slug === 'hoodie-organic-fusion')).toBe(false);
    expect(await audit('product_publish')).toHaveLength(0);
    await adjust(shop, m, 'set', 1, 'Primera tanda cosida');
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    expect(pieceState((await market(shop)).pieces.find((p) => p.id === id)!)).toBe('last');
  });

  it('una publicada que se agota vendiendo se puede editar («Publicar cambios») y, despublicada, volver al Archivo', async () => {
    const { id, v } = await draftWithSize();
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    const o = await createOrder(db, [{ variant_id: v, quantity: 3 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_9']);
    await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_9', 'cs_9', o.total_cents, 'pi_9']);
    expect(await stockOf(db, v)).toBe(0);
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    await one(shop, 'public.admin_product_unpublish($1::uuid)', [id]);
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    expect(archiveItems(await storeView()).find((x) => x.product.slug === 'hoodie-organic-fusion')?.label).toBe('VENDIDA');
  });

  it('no se publica sin tallas activas', async () => {
    const { id } = await save(shop, null, piece());
    await expect(one(shop, 'public.admin_product_publish($1::uuid)', [id])).rejects.toThrow(/publish_incomplete/);
    await expect(one(shop, 'public.admin_product_publish($1::uuid)', [randomUUID()])).rejects.toThrow(/unknown_product/);
  });

  it('las piezas antiguas siguen a la venta y «mostrar quedan» llega a la tienda', async () => {
    const view = await storeView();
    expect(view.productBySlug('gorro-espuma')).not.toBeNull();
    expect(view.productBySlug('gorro-espuma')!.showLeft).toBe(true);
    const gorro = SEED.products.find((p) => p.slug === 'gorro-espuma')!;
    await db.query('update public.products set show_left = false where id = $1', [gorro.id]);
    expect((await storeView()).productBySlug('gorro-espuma')!.showLeft).toBe(false);
  });
});

describe('tallas', () => {
  it('valida opciones del soporte, SKU único, precio > 0 y tallas repetidas', async () => {
    const { id } = await draftWithSize();
    const bad: [object, RegExp][] = [
      [{ options: { medida: 'A3' }, sku: 'X-1', price_cents: 100 }, /invalid_options/],
      [{ options: { talla: 'L', otra: 'x' }, sku: 'X-1', price_cents: 100 }, /invalid_options/],
      [{ options: { talla: ' ' }, sku: 'X-1', price_cents: 100 }, /invalid_options/],
      [{ options: { talla: 'L' }, sku: 'con espacio', price_cents: 100 }, /invalid_sku/],
      [{ options: { talla: 'L' }, sku: 'X-1', price_cents: 0 }, /invalid_price/],
      [{ options: { talla: 'L' }, sku: 'X-1', price_cents: '12.5' }, /invalid_price/],
      [{ options: { talla: 'L' }, sku: SEED.variants[0]!.sku, price_cents: 100 }, /sku_taken/],
      [{ options: { talla: 'M' }, sku: 'OF-HOO-M2', price_cents: 100 }, /variant_exists/],
      [{ options: { talla: 'L' }, sku: 'X-1', price_cents: 100, stock: 10 }, /edition_exceeded/],
      [{ options: { talla: 'L' }, sku: 'X-1', price_cents: 100, active: 'quizá' }, /invalid_variant/],
    ];
    for (const [data, err] of bad) await expect(addVariant(shop, id, data), JSON.stringify(data)).rejects.toThrow(err);
    // El SKU se guarda en mayúsculas; la edición conserva el id.
    const l = await addVariant(shop, id, { options: { talla: 'L' }, sku: 'of-hoo-l', price_cents: 12400, stock: 2 });
    await one(shop, 'public.admin_variant_save($1::uuid, $2::uuid, $3::jsonb)', [id, l, JSON.stringify({ options: { talla: 'L' }, sku: 'OF-HOO-L', price_cents: 13000, active: false })]);
    const d = (await detail(shop, 'hoodie-organic-fusion'))!.piece!;
    expect(d.variants.map((x) => [x.sku, x.price_cents, x.active])).toEqual([['OF-HOO-M', 12400, true], ['OF-HOO-L', 13000, false]]);
    expect((await audit('variant_save'))[0]!.detail).toMatchObject({ price_cents: { antes: 12400, despues: 13000 }, active: { antes: true, despues: false } });
    await expect(one(shop, 'public.admin_variant_save($1::uuid, $2::uuid, $3::jsonb)', [id, randomUUID(), JSON.stringify({ options: { talla: 'S' }, sku: 'X-9', price_cents: 1 })])).rejects.toThrow(/unknown_variant/);
  });

  it('las láminas piden medida y papel, en el orden del soporte', async () => {
    const { id } = await save(shop, null, piece({ slug: 'lamina-st', support_id: LAMINA, edition: 'numerada', edition_size: 20 }));
    await addVariant(shop, id, { options: { papel: 'Algodón 310 g', medida: 'A3' }, sku: 'ST-LAM-A3', price_cents: 4500, stock: 13 });
    expect((await detail(shop, 'lamina-st'))!.piece!.variants[0]!.label).toBe('A3 · Algodón 310 g');
  });
});

describe('ajustar stock', () => {
  it('suma, resta o deja en un valor; con motivo; queda el movimiento y el registro', async () => {
    const { v } = await draftWithSize();
    expect(await adjust(shop, v, 'delta', 2)).toBe(5);
    expect(await adjust(shop, v, 'delta', -1, 'Una con tara')).toBe(4);
    expect(await adjust(owner, v, 'set', 1, 'Recuento de inventario')).toBe(1);
    expect(await adjust(owner, v, 'set', 1, 'Sin cambios')).toBe(1);
    const moves = (await detail(owner, 'hoodie-organic-fusion'))!.piece!.movements;
    expect(moves.map((m) => [m.delta, m.stock_after, m.reason])).toEqual([[-3, 1, 'Recuento de inventario'], [-1, 4, 'Una con tara'], [2, 5, 'Recuento del taller'], [3, 3, 'Alta de talla']]);
    const logs = await audit('stock_adjust');
    expect(logs).toHaveLength(3);
    expect(logs[2]).toMatchObject({ user_id: owner, target: v, detail: { sku: 'OF-HOO-M', stock: { antes: 4, despues: 1 }, motivo: 'Recuento de inventario' } });
  });

  it('nunca negativo, nunca por debajo de las reservas vivas, nunca por encima de la edición, nunca sin motivo', async () => {
    const { v } = await draftWithSize();
    await expect(adjust(shop, v, 'delta', -4)).rejects.toThrow(/invalid_adjust/);
    await expect(adjust(shop, v, 'set', -1)).rejects.toThrow(/invalid_adjust/);
    await expect(adjust(shop, v, 'bulk', 1)).rejects.toThrow(/invalid_adjust/);
    await expect(adjust(shop, v, 'delta', 1, ' ab ')).rejects.toThrow(/adjust_reason/);
    await expect(adjust(shop, v, 'delta', 10)).rejects.toThrow(/edition_exceeded/);
    await expect(adjust(shop, randomUUID(), 'delta', 1)).rejects.toThrow(/unknown_variant/);
    // Dos personas pagando a medias: el stock no puede bajar de 2.
    const G = variantId('gorro-espuma', 'ÚNICA');
    await createOrder(db, [{ variant_id: G, quantity: 2 }]);
    await expect(adjust(shop, G, 'set', 1)).rejects.toThrow(/below_reserved/);
    expect(await adjust(shop, G, 'set', 2)).toBe(2);
    expect(await stockOf(db, v)).toBe(3);
  });

  it('Fase 1: un ajuste a 0 desde el panel saca la pieza del Market y la pasa al Archivo de la tienda', async () => {
    const before = await storeView();
    expect(marketItems(before).some((m) => m.product.slug === 'gorro-espuma')).toBe(true);
    await adjust(shop, variantId('gorro-espuma', 'ÚNICA'), 'set', 0, 'Vendido en el mercadillo');
    const after = await storeView();
    expect(marketItems(after).some((m) => m.product.slug === 'gorro-espuma')).toBe(false);
    expect(archiveItems(after).find((m) => m.product.slug === 'gorro-espuma')?.label).toBe('VENDIDA');
    const p = (await market(shop)).pieces.find((x) => x.slug === 'gorro-espuma')!;
    expect(pieceState(p)).toBe('out');
  });
});

describe('fotos', () => {
  it('añadir (URL del bucket, de esta pieza, alt y tamaño), ordenar y quitar; la primera es la portada', async () => {
    const { id } = await draftWithSize();
    const other = SEED.products[0]!.id;
    const bad: [string, string, number, number, RegExp][] = [
      ['https://otra.web/x.webp', 'Delante', 10, 10, /invalid_image/],
      [IMG(id).replace('https://', 'http://'), 'Delante', 10, 10, /invalid_image/],
      [IMG(id).replace('.webp', '.svg'), 'Delante', 10, 10, /invalid_image/],
      [IMG(id).replace('.webp', '.jpg'), 'Delante', 10, 10, /invalid_image/],
      [IMG(id, 'foto'), 'Delante', 10, 10, /invalid_image/],
      [IMG(other), 'Delante', 10, 10, /invalid_image/], // la carpeta es de otra pieza
      [IMG(id), '  ', 10, 10, /alt_required/],
      [IMG(id), 'Delante', 0, 10, /invalid_image/],
      [IMG(id), 'Delante', 10, 10001, /invalid_image/],
    ];
    for (const [url, alt, w, h, err] of bad) await expect(addImg(shop, id, url, alt, w, h), url).rejects.toThrow(err);
    const a = await addImg(shop, id, IMG(id), 'Delante');
    const b = await addImg(shop, id, IMG(id), 'Espalda', 2400, 1600);
    const c = await addImg(shop, id, IMG(id), 'Detalle');
    const imgs = async () => (await detail(shop, 'hoodie-organic-fusion'))!.piece!.images;
    const order = async () => (await imgs()).map((i) => [i.id, i.position]);
    expect(await order()).toEqual([[a, 0], [b, 1], [c, 2]]);
    expect((await imgs())[1]).toMatchObject({ width: 2400, height: 1600 });
    await one(shop, 'public.admin_product_image_reorder($1::uuid, $2::uuid[])', [id, [c, a, b]]);
    expect(await order()).toEqual([[c, 0], [a, 1], [b, 2]]);
    expect((await market(shop)).pieces.find((p) => p.id === id)!.image).toMatchObject({ alt: 'Detalle', width: 1920, height: 2400 });
    for (const wrong of [[a, b], [a, b, c, c], [a, b, randomUUID()]]) {
      await expect(one(shop, 'public.admin_product_image_reorder($1::uuid, $2::uuid[])', [id, wrong])).rejects.toThrow(/invalid_order/);
    }
    const aUrl = (await imgs()).find((i) => i.id === a)!.url;
    const url = await one<string>(owner, 'public.admin_product_image_remove($1::uuid)', [a]);
    expect(url).toBe(aUrl);
    expect(await order()).toEqual([[c, 0], [b, 1]]);
    expect((await audit('product_image_remove'))[0]).toMatchObject({ user_id: owner, target: id });
    expect((await audit('product_image_add'))[0]!.detail).toMatchObject({ width: 1920, height: 2400 });
    expect((await audit('product_image_reorder'))[0]!.detail.orden).toEqual({ antes: [a, b, c], despues: [c, a, b] });
    await expect(one(owner, 'public.admin_product_image_remove($1::uuid)', [a])).rejects.toThrow(/unknown_image/);
    // La tienda (anon) lee el tamaño para reservar el hueco.
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    expect(await as(db, 'anon', 'select width, height from public.product_images where product_id = $1 order by position', [id])).toEqual([
      { width: 1920, height: 2400 }, { width: 2400, height: 1600 }]);
  });

  it('como mucho 12 fotos por pieza', async () => {
    const { id } = await draftWithSize();
    for (let i = 0; i < 12; i++) await addImg(shop, id, IMG(id), `Foto ${i}`);
    await expect(addImg(shop, id, IMG(id), 'Una más')).rejects.toThrow(/too_many_images/);
  });
});

describe('rendimiento', () => {
  it('las vendidas de cada talla se cuentan con índice (admin_market la mira por cada talla)', async () => {
    const idx = await db.query<{ indexdef: string }>(`select indexdef from pg_indexes where schemaname = 'public' and tablename = 'order_lines'`);
    expect(idx.rows.some((r) => /\(variant_id\)/.test(r.indexdef))).toBe(true);
  });
});

describe('KPIs del Market', () => {
  it('SQL y TS dicen lo mismo (stock, reservas, costes, última unidad y drops sin abrir)', async () => {
    const { id, v } = await draftWithSize();
    await one(shop, 'public.admin_product_publish($1::uuid)', [id]);
    await save(shop, id, piece({ cost: { materials_cents: 2100, minutes: 150, packaging_cents: 250 } }));
    await adjust(shop, v, 'set', 2);
    const G = variantId('gorro-espuma', 'ÚNICA');
    await save(owner, SEED.products.find((p) => p.slug === 'gorro-espuma')!.id, {
      slug: 'gorro-espuma', name: 'Gorro Espuma', drop_id: DROP1, artwork_id: SEED.artworks[2]!.id, support_id: SEED.supports[2]!.id,
      edition: 'limitada', edition_size: 50, description: '', care: '', cost: { materials_cents: 900, minutes: 7, packaging_cents: 100 },
    });
    await createOrder(db, [{ variant_id: G, quantity: 6 }]); // queda 1 disponible: «última unidad»
    await db.query(`update public.settings set value = '1000'::jsonb where key = 'workshop_rate_cents'`);
    const m = await market(owner);
    expect(m.rate_cents).toBe(1000);
    expect(m.kpis).toEqual(marketKpis(m.pieces, m.rate_cents));
    expect(m.kpis.costed_pieces).toBe(2);
    expect(m.kpis.tied_cost_cents).toBe(2 * (2100 + 2500) + 1 * (900 + 117));
    expect(m.kpis.last_unit_pieces).toBeGreaterThanOrEqual(1);
    expect(m.kpis.market_pieces).toBe(m.pieces.filter((p) => ['ok', 'last'].includes(pieceState(p))).length);
    // Sin ningún coste: null («sin datos»), no 0.
    await db.query('delete from public.product_costs');
    const n = await market(owner);
    expect(n.kpis.tied_cost_cents).toBeNull();
    expect(n.kpis).toEqual(marketKpis(n.pieces, n.rate_cents));
  });

  it('vendidas: cuenta lo cobrado que descontó stock', async () => {
    const G = variantId('gorro-espuma', 'ÚNICA');
    const o = await createOrder(db, [{ variant_id: G, quantity: 2 }]);
    await as(db, 'service_role', 'select public.checkout_attach_session($1::uuid, $2)', [o.order_id, 'cs_1']);
    await as(db, 'service_role', 'select public.checkout_confirm_paid($1, $2, $3, $4)', ['evt_1', 'cs_1', o.total_cents, 'pi_1']);
    const v = (await detail(shop, 'gorro-espuma'))!.piece!.variants[0]!;
    expect(v).toMatchObject({ sold: 2, held: 0, stock: 5 });
  });
});

describe('Storage: bucket «productos»', () => {
  it('nadie lista el bucket desde fuera; escribir, ver la lista y borrar, solo dueño o tienda con segundo factor', async () => {
    db = await freshDb({ storage: true });
    owner = await addStaff(db, 'dueno');
    shop = await addStaff(db, 'tienda');
    workshop = await addStaff(db, 'taller');
    const bucket = (await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'productos'`)).rows[0]!;
    // Público para descargar por su URL (sin política de lectura); solo WebP (el servidor recodifica cada foto) y 4 MB.
    expect(bucket).toEqual({ public: true, file_size_limit: 4194304, allowed_mime_types: ['image/webp'] });
    const name = (ext = 'webp') => `${randomUUID()}/${randomUUID()}.${ext}`;
    const put = (user: string | null, n: string, aal = 'aal2', b = 'productos') =>
      asUser(db, user, `insert into storage.objects (bucket_id, name) values ($1, $2)`, [b, n], aal);
    await db.query(`insert into storage.buckets (id, name) values ('otro', 'otro')`);
    const a = name(), b = name();
    await put(shop, a);
    await put(owner, b);
    await expect(put(workshop, name())).rejects.toThrow(/row-level security/);
    await expect(put(owner, name(), 'aal1')).rejects.toThrow(/row-level security/);
    await expect(put(null, name())).rejects.toThrow(/row-level security/);
    await expect(put(shop, name(), 'aal2', 'otro')).rejects.toThrow(/row-level security/);
    await expect(as(db, 'anon', `insert into storage.objects (bucket_id, name) values ('productos', $1)`, [name()])).rejects.toThrow(/row-level security/);
    // Solo nombres <uuid de la pieza>/<uuid>.webp (los que genera el servidor).
    for (const bad of ['p/1.webp', `${randomUUID()}/foto.webp`, name('jpg'), name('svg'), `${randomUUID()}/../${randomUUID()}.webp`, `x/${name()}`]) {
      await expect(put(shop, bad), bad).rejects.toThrow(/row-level security/);
    }
    // Listar (y con eso descubrir fotos de borradores o de drops sin anunciar): ni anon, ni el taller, ni sin segundo factor.
    const list = `select name from storage.objects where bucket_id = 'productos' order by name`;
    expect(await as(db, 'anon', list)).toEqual([]);
    expect(await asUser(db, workshop, list)).toEqual([]);
    expect(await asUser(db, owner, list, [], 'aal1')).toEqual([]);
    expect((await asUser(db, shop, list)).map((r) => r.name)).toEqual([a, b].sort());
    // Sin política de cambio: nadie sobrescribe ni renombra una foto ya subida (se sube con upsert: false).
    await asUser(db, shop, `update storage.objects set name = $2 where name = $1`, [a, name()]);
    expect((await db.query(`select 1 from storage.objects where name = $1`, [a])).rows).toHaveLength(1);
    // Borrar: el taller no ve nada que borrar; la tienda sí.
    await asUser(db, workshop, `delete from storage.objects where name = $1`, [a]);
    expect((await db.query(`select 1 from storage.objects where name = $1`, [a])).rows).toHaveLength(1);
    await asUser(db, shop, `delete from storage.objects where name = $1`, [a]);
    expect((await db.query(`select 1 from storage.objects where name = $1`, [a])).rows).toHaveLength(0);
  });
});
