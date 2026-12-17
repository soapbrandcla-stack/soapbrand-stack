import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  dropLabel, filterPieces, fromPrice, publishBlocker, hoursLabel, lastUnitSizes, marketKpis, MARKET_TABS, pieceMargin, pieceState, runLabel, severalPrices, slugify,
  stockSummary, tabCounts, type MarketVariant, type PieceFacts,
} from '@/modules/market/domain';
import { hoursToMinutes, readAdjust, readPiece, readVariant } from '@/modules/market/forms';
import { moveImage, pathFromUrl, projectOrigin, reencodeImage, removeProductImage, sniffImage, uploadProductImage, MAX_IMAGE_BYTES, MAX_SIDE, type StorageBucket } from '@/modules/market/images';
import { demoMarket, demoPiece } from '@/modules/market/demo';
import { errorCode } from '@/modules/crm/errors';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const V = (o: Partial<MarketVariant> = {}): MarketVariant => ({ id: 'v', sku: 'X', options: { talla: 'M' }, label: 'M', price_cents: 12400, stock: 3, held: 0, sold: 0, active: true, ...o });
const P = (o: Partial<PieceFacts> = {}): PieceFacts => ({
  id: 'p', slug: 'p', name: 'Pieza', status: 'published', active: true, edition: 'limitada', edition_size: 12, show_left: true, description: '', care: '',
  updated_at: '2026-12-16T10:00:00Z', drop: { id: 'd', slug: 'd', number: '01', name: 'Organic Fusion', open: true, visible: true },
  support: { id: 's', slug: 'hoodie', name: 'Hoodie', category: 'prenda', options: ['talla'] }, artwork: null, cost: null, image: null, images_count: 0,
  variants: [V()], ...o,
});

describe('estado de una pieza', () => {
  it('borrador, despublicada, agotada (Archivo), drop sin abrir, última unidad y visible', () => {
    expect(pieceState(P({ status: 'draft' }))).toBe('draft');
    expect(pieceState(P({ status: 'hidden' }))).toBe('hidden');
    expect(pieceState(P({ active: false }))).toBe('hidden');
    expect(pieceState(P({ variants: [V({ stock: 0 })] }))).toBe('out');
    expect(pieceState(P({ variants: [V({ stock: 2, held: 2 })] }))).toBe('out');
    expect(pieceState(P({ variants: [V({ stock: 5, active: false })] }))).toBe('out');
    expect(pieceState(P({ drop: { ...P().drop, open: false } }))).toBe('soon');
    expect(pieceState(P({ variants: [V({ stock: 4 }), V({ stock: 2, held: 1 })] }))).toBe('last');
    expect(pieceState(P())).toBe('ok');
  });

  it('pestañas: En el Market, Agotadas, Borradores (con las despublicadas) y Todas; filtro por colección', () => {
    const list = [P({ id: 'a' }), P({ id: 'b', status: 'draft' }), P({ id: 'c', status: 'hidden' }), P({ id: 'd', variants: [V({ stock: 0 })] }),
      P({ id: 'e', drop: { ...P().drop, id: 'd2', slug: 'st', open: false } })];
    expect(MARKET_TABS.map((t) => t.label)).toEqual(['En el Market', 'Agotadas', 'Borradores', 'Todas']);
    expect(tabCounts(list)).toEqual({ market: 1, out: 1, draft: 2, all: 5 });
    expect(filterPieces(list, 'raro').map((p) => p.id)).toEqual(['a']);
    expect(filterPieces(list, 'all', 'st').map((p) => p.id)).toEqual(['e']);
    expect(filterPieces(list, 'all', 'd2').map((p) => p.id)).toEqual(['e']);
  });
});

describe('KPIs del Market', () => {
  it('solo cuenta lo que se vende ahora, con disponible = stock − reservas', () => {
    const list = [
      P({ id: 'a', variants: [V({ stock: 3, held: 1, price_cents: 1000 }), V({ stock: 1, price_cents: 2000 })], cost: { materials_cents: 100, minutes: 30, packaging_cents: 50 } }),
      P({ id: 'b', variants: [V({ stock: 5, price_cents: 500 })] }),
      P({ id: 'c', status: 'draft', variants: [V({ stock: 9 })] }),
      P({ id: 'd', drop: { ...P().drop, open: false } }),
    ];
    expect(marketKpis(list, 1200)).toEqual({
      market_pieces: 2, market_units: 2 + 1 + 5, market_value_cents: 2 * 1000 + 2000 + 5 * 500,
      costed_pieces: 1, tied_cost_cents: 3 * (100 + 600), last_unit_pieces: 1,
    });
    expect(marketKpis([P()], 1200).tied_cost_cents).toBeNull();
    expect(marketKpis([], 1200)).toEqual({ market_pieces: 0, market_units: 0, market_value_cents: 0, costed_pieces: 0, tied_cost_cents: null, last_unit_pieces: 0 });
  });
});

describe('textos de la lista', () => {
  it('tirada como el diseño', () => {
    expect(runLabel('unica', 1)).toBe('Pieza única');
    expect(runLabel('limitada', 12)).toBe('Edición de 12');
    expect(runLabel('numerada', 20)).toBe('Numerada 20');
    expect(runLabel(null, null)).toBe('Sin tirada');
  });
  it('stock por talla, última unidad, precio y colección', () => {
    const p = P({ variants: [V({ label: 'S', stock: 2 }), V({ label: 'M', stock: 1, price_cents: 9900 }), V({ label: 'XL', stock: 7, active: false })] });
    expect(stockSummary(p)).toBe('S 2 · M 1');
    expect(stockSummary(P({ variants: [] }))).toBe('—');
    expect(stockSummary(P({ variants: [V({ label: '', stock: 7 })] }))).toBe('Única 7');
    expect(lastUnitSizes(p)).toEqual(['M']);
    expect(fromPrice(p)).toBe(9900);
    expect(fromPrice(P({ variants: [] }))).toBeNull();
    expect(severalPrices(p)).toBe(true);
    expect(dropLabel({ number: '02', name: 'Sweet Temptation' })).toBe('Drop 02 · Sweet Temptation');
    expect(hoursLabel(150)).toBe('2,5 h');
    expect(hoursLabel(120)).toBe('2 h');
    expect(hoursLabel(100)).toBe('1,67 h');
  });
  it('margen: con el precio más bajo; sin coste, null («Sin coste»)', () => {
    expect(pieceMargin(P(), 1200)).toBeNull();
    expect(pieceMargin(P({ variants: [], cost: { materials_cents: 1, minutes: 1, packaging_cents: 1 } }), 1200)).toBeNull();
    const m = pieceMargin(P({ cost: { materials_cents: 2100, minutes: 150, packaging_cents: 250 } }), 1200)!;
    expect(m.marginBp).toBe(4574);
  });
  it('slug a partir del nombre', () => {
    expect(slugify('Hoodie Organic Fusion')).toBe('hoodie-organic-fusion');
    expect(slugify('  Pañuelo «Único» · Seda 90×90 ')).toBe('panuelo-unico-seda-90-90');
    expect(slugify('Lámina Sábana')).toBe('lamina-sabana');
    expect(slugify('x'.repeat(100)).length).toBe(80);
  });
});

const UUID1 = '10000000-0000-4000-8000-000000000001';
const BASE = { nombre: 'Hoodie Organic Fusion', slug: 'hoodie-organic-fusion', coleccion: UUID1, arte: UUID1, soporte: UUID1, tirada: 'limitada', unidades: '12',
  descripcion: '  Tres semanas.\nSin ganas. ', cuidados: ' Algodón · lavar a 30 °C ', quedan: '1' };

describe('formularios', () => {
  it('ficha: limpia textos y valida', () => {
    const r = readPiece(form(BASE));
    expect(r).toEqual({ ok: true, data: { slug: 'hoodie-organic-fusion', name: 'Hoodie Organic Fusion', drop_id: UUID1, artwork_id: UUID1, support_id: UUID1,
      edition: 'limitada', edition_size: 12, description: 'Tres semanas.\nSin ganas.', care: 'Algodón · lavar a 30 °C', show_left: true } });
    expect(readPiece(form({ ...BASE, tirada: 'unica', unidades: '' }))).toMatchObject({ ok: true, data: { edition_size: 1 } });
    expect(readPiece(form({ ...BASE, quedan: '' }))).toMatchObject({ ok: true, data: { show_left: false } });
    expect(readPiece(form({ ...BASE, nombre: ' ' }))).toEqual({ ok: false, error: 'invalid_name' });
    expect(readPiece(form({ ...BASE, slug: 'Mal Slug' }))).toEqual({ ok: false, error: 'invalid_slug' });
    expect(readPiece(form({ ...BASE, slug: '', nombre: 'Lámina Sábana Tendida' }))).toMatchObject({ ok: true, data: { slug: 'lamina-sabana-tendida' } });
    expect(readPiece(form({ ...BASE, slug: '', nombre: '¡¡' }))).toEqual({ ok: false, error: 'invalid_slug' });
    expect(readPiece(form({ ...BASE, coleccion: 'x' }))).toEqual({ ok: false, error: 'invalid_reference' });
    expect(readPiece(form({ ...BASE, tirada: 'otra' }))).toEqual({ ok: false, error: 'invalid_edition' });
    expect(readPiece(form({ ...BASE, unidades: '0' }))).toEqual({ ok: false, error: 'invalid_edition' });
    expect(readPiece(form({ ...BASE, descripcion: 'x'.repeat(2001) }))).toEqual({ ok: false, error: 'text_too_long' });
  });
  it('coste: en euros y horas; vacío = sin coste; ilegible = error', () => {
    const c = (o: Record<string, string>) => readPiece(form({ ...BASE, con_coste: '1', ...o }));
    expect(c({ materiales: '21', horas: '2,5', packaging: '2,50' })).toMatchObject({ ok: true, data: { cost: { materials_cents: 2100, minutes: 150, packaging_cents: 250 } } });
    expect(c({ materiales: '1.250,50 €', horas: '3 h', packaging: '' })).toMatchObject({ ok: true, data: { cost: { materials_cents: 125050, minutes: 180, packaging_cents: 0 } } });
    expect(c({ materiales: '', horas: '', packaging: '' })).toMatchObject({ ok: true, data: { cost: null } });
    expect(c({ materiales: 'mucho', horas: '1', packaging: '' })).toEqual({ ok: false, error: 'invalid_cost' });
    expect(c({ materiales: '1', horas: '-1', packaging: '' })).toEqual({ ok: false, error: 'invalid_cost' });
    expect(readPiece(form(BASE))).toMatchObject({ ok: true, data: { slug: 'hoodie-organic-fusion' } });
    expect('cost' in (readPiece(form(BASE)) as { data: object }).data).toBe(false);
  });
  it('horas → minutos', () => {
    expect(hoursToMinutes('2,5')).toBe(150);
    expect(hoursToMinutes('0.25')).toBe(15);
    expect(hoursToMinutes('2.333')).toBeNull();
    expect(hoursToMinutes('abc')).toBeNull();
  });
  it('talla: una casilla por opción del soporte, SKU en mayúsculas, precio en euros, stock solo en el alta', () => {
    expect(readVariant(form({ opcion_talla: ' M ', sku: 'of-hoo-m', precio: '124', stock: '3' }), ['talla'], true))
      .toEqual({ ok: true, data: { options: { talla: 'M' }, sku: 'OF-HOO-M', price_cents: 12400, stock: 3 } });
    expect(readVariant(form({ opcion_talla: 'M', sku: 'OF-HOO-M', precio: '124,50', activa: '1' }), ['talla'], false))
      .toEqual({ ok: true, data: { options: { talla: 'M' }, sku: 'OF-HOO-M', price_cents: 12450, active: true } });
    expect(readVariant(form({ opcion_medida: 'A3', sku: 'X-1', precio: '45' }), ['medida', 'papel'], true)).toEqual({ ok: false, error: 'invalid_options' });
    expect(readVariant(form({ opcion_talla: 'M', sku: 'con espacio', precio: '1' }), ['talla'], true)).toEqual({ ok: false, error: 'invalid_sku' });
    expect(readVariant(form({ opcion_talla: 'M', sku: 'X-1', precio: '0' }), ['talla'], true)).toEqual({ ok: false, error: 'invalid_price' });
    expect(readVariant(form({ opcion_talla: 'M', sku: 'X-1', precio: '1', stock: '-2' }), ['talla'], true)).toEqual({ ok: false, error: 'invalid_adjust' });
  });
  it('ajustar stock: sumar/restar o dejar en un valor, siempre con motivo', () => {
    const t = '50000000-0000-4000-8000-000000000001';
    expect(readAdjust(form({ talla: t, modo: 'delta', cantidad: '+3', motivo: 'Llegan del taller' }))).toEqual({ ok: true, data: { variant: t, mode: 'delta', value: 3, reason: 'Llegan del taller' } });
    expect(readAdjust(form({ talla: t, modo: 'delta', cantidad: '−2', motivo: 'Taras' }))).toMatchObject({ ok: true, data: { value: -2 } });
    expect(readAdjust(form({ talla: t, modo: 'set', cantidad: '0', motivo: 'Recuento' }))).toMatchObject({ ok: true, data: { mode: 'set', value: 0 } });
    expect(readAdjust(form({ talla: t, modo: 'set', cantidad: '-1', motivo: 'Recuento' }))).toEqual({ ok: false, error: 'invalid_adjust' });
    expect(readAdjust(form({ talla: t, modo: 'delta', cantidad: '0', motivo: 'Recuento' }))).toEqual({ ok: false, error: 'invalid_adjust' });
    expect(readAdjust(form({ talla: t, modo: 'delta', cantidad: '2', motivo: 'ok' }))).toEqual({ ok: false, error: 'adjust_reason' });
    expect(readAdjust(form({ talla: 'x', modo: 'delta', cantidad: '2', motivo: 'Recuento' }))).toEqual({ ok: false, error: 'unknown_variant' });
  });
  it('los errores nuevos de la base se reconocen', () => {
    for (const e of ['slug_taken', 'below_reserved', 'edition_exceeded', 'publish_incomplete', 'adjust_reason', 'sku_taken', 'invalid_order', 'publish_no_stock']) expect(errorCode(e)).toBe(e);
  });
});

describe('publicar: nunca una pieza sin stock (saldría en el Archivo como «VENDIDA» sin haber vendido nada)', () => {
  it('borrador o despublicada: hace falta tirada, una talla activa y stock en alguna talla activa', () => {
    expect(publishBlocker(P({ status: 'draft' }))).toBeNull();
    expect(publishBlocker(P({ status: 'draft', edition: null }))).toBe('publish_incomplete');
    expect(publishBlocker(P({ status: 'draft', variants: [] }))).toBe('publish_incomplete');
    expect(publishBlocker(P({ status: 'draft', variants: [V({ active: false })] }))).toBe('publish_incomplete');
    expect(publishBlocker(P({ status: 'draft', variants: [V({ stock: 0 })] }))).toBe('publish_no_stock');
    // El stock de una talla desactivada no cuenta.
    expect(publishBlocker(P({ status: 'hidden', variants: [V({ stock: 0 }), V({ stock: 4, active: false })] }))).toBe('publish_no_stock');
    expect(publishBlocker(P({ status: 'hidden', variants: [V({ stock: 0 }), V({ stock: 1 })] }))).toBeNull();
  });
  it('lo que se agotó vendiendo sí vuelve (al Archivo es verdad) y una publicada se puede seguir editando', () => {
    expect(publishBlocker(P({ status: 'hidden', variants: [V({ stock: 0, sold: 3 })] }))).toBeNull();
    expect(publishBlocker(P({ status: 'published', variants: [V({ stock: 0 })] }))).toBeNull();
    expect(publishBlocker(P({ status: 'published', active: false, variants: [V({ stock: 0 })] }))).toBe('publish_no_stock');
  });
});

// Primeros bytes reales de cada formato.
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const WEBP = Uint8Array.from([...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBPVP8 ')]);
const AVIF = Uint8Array.from([0, 0, 0, 0x1c, ...ascii('ftypavif'), 0, 0, 0, 0, ...ascii('avifmif1miaf')]);
const AVIF_COMPAT = Uint8Array.from([0, 0, 0, 0x1c, ...ascii('ftypmif1'), 0, 0, 0, 0, ...ascii('mif1avifmiaf')]);
const HEIC = Uint8Array.from([0, 0, 0, 0x18, ...ascii('ftypheic'), 0, 0, 0, 0, ...ascii('mif1heic')]);
const SVG = Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg">'));
const GIF = Uint8Array.from(ascii('GIF89a......'));

describe('fotos: tipo real por la cabecera de bytes', () => {
  it('JPEG, PNG, WebP y AVIF sí; HEIC, SVG, GIF o vacío no', () => {
    expect(sniffImage(JPEG)).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(sniffImage(PNG)).toEqual({ mime: 'image/png', ext: 'png' });
    expect(sniffImage(WEBP)).toEqual({ mime: 'image/webp', ext: 'webp' });
    expect(sniffImage(AVIF)).toEqual({ mime: 'image/avif', ext: 'avif' });
    expect(sniffImage(AVIF_COMPAT)).toEqual({ mime: 'image/avif', ext: 'avif' });
    for (const b of [HEIC, SVG, GIF, new Uint8Array()]) expect(sniffImage(b)).toBeNull();
  });
  it('origen y rutas del bucket', () => {
    expect(projectOrigin('https://abc.supabase.co/')).toBe('https://abc.supabase.co');
    expect(projectOrigin('http://abc.supabase.co')).toBeNull();
    expect(projectOrigin(undefined)).toBeNull();
    const o = 'https://abc.supabase.co';
    expect(pathFromUrl(o, `${o}/storage/v1/object/public/productos/p/x.webp`)).toBe('p/x.webp');
    expect(pathFromUrl(o, `https://otra.co/storage/v1/object/public/productos/p/x.webp`)).toBeNull();
    expect(pathFromUrl(o, `${o}/storage/v1/object/public/productos/../x.webp`)).toBeNull();
  });
  it('subir y bajar sin arrastrar', () => {
    expect(moveImage(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveImage(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b']);
    expect(moveImage(['a', 'b', 'c'], 'a', 'up')).toBeNull();
    expect(moveImage(['a', 'b', 'c'], 'c', 'down')).toBeNull();
    expect(moveImage(['a'], 'z', 'up')).toBeNull();
  });
});

// Fotos de verdad (hechas con sharp): un JPEG de móvil con GPS, cámara, autor y orientación EXIF.
const photo = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#ff3a2f' } });
let PHONE_JPEG: Uint8Array, PNG_IMG: Uint8Array, WEBP_IMG: Uint8Array, AVIF_IMG: Uint8Array, HUGE: Uint8Array;
beforeAll(async () => {
  PHONE_JPEG = new Uint8Array(await photo(300, 200).jpeg().withMetadata({ orientation: 6 }).withExif({
    IFD0: { Make: 'PhoneCo', Model: 'X1', Artist: 'Albert' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 23/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '2/1 10/1 0/1' },
  }).toBuffer());
  PNG_IMG = new Uint8Array(await photo(40, 50).png().toBuffer());
  WEBP_IMG = new Uint8Array(await photo(40, 50).webp().toBuffer());
  AVIF_IMG = new Uint8Array(await photo(40, 50).avif().toBuffer());
  HUGE = new Uint8Array(await photo(3600, 2400).jpeg({ quality: 40 }).toBuffer());
});
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const re = async (b: Uint8Array, maxPixels?: number) => {
  const r = await reencodeImage(b, maxPixels);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('fotos: el servidor recodifica cada una (RGPD: sin GPS ni cámara; y se comprueba que es una imagen de verdad)', () => {
  it('quita EXIF, XMP e ICC, aplica la orientación y devuelve WebP con su tamaño', async () => {
    expect(text(PHONE_JPEG)).toContain('PhoneCo');
    const r = await re(PHONE_JPEG);
    expect(r).toMatchObject({ width: 200, height: 300 });
    const meta = await sharp(r.bytes).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 200, height: 300 });
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(text(r.bytes)).not.toMatch(/PhoneCo|Albert|GPS/);
  });
  it(`el lado largo, como mucho ${MAX_SIDE} px (sin agrandar las pequeñas)`, async () => {
    expect(await re(HUGE)).toMatchObject({ width: MAX_SIDE, height: 1600 });
    expect(await re(PNG_IMG)).toMatchObject({ width: 40, height: 50 });
    for (const b of [WEBP_IMG, AVIF_IMG]) expect((await sharp((await re(b)).bytes).metadata()).format).toBe('webp');
  });
  it('lo que no se puede abrir, no pasa; lo que va pegado detrás de la imagen (políglota), se pierde; y nada de bombas de píxeles', async () => {
    expect(await reencodeImage(JPEG)).toEqual({ ok: false, error: 'image_unreadable' });
    const poly = new Uint8Array([...PNG_IMG, ...ascii('<script>alert(1)</script>')]);
    expect(sniffImage(poly)?.ext).toBe('png');
    expect(text((await re(poly)).bytes)).not.toContain('<script>');
    expect(await reencodeImage(HUGE, 1000)).toEqual({ ok: false, error: 'image_too_big' });
  });
});

describe('subida a Storage (cliente simulado)', () => {
  const PRODUCT = '40000000-0000-4000-8000-000000000001';
  const NAME = '9b2f0d4e-1c3a-4e5b-8f6a-7d8e9f0a1b2c';
  const setup = (rpcError: string | null = null) => {
    const storage = { upload: vi.fn<StorageBucket['upload']>(async () => ({ error: null })), remove: vi.fn(async () => ({ error: null })) } satisfies StorageBucket;
    const rpc = vi.fn(async () => (rpcError ? { data: null, error: { message: rpcError } } : { data: 'img-1', error: null }));
    return { storage, rpc, input: { productId: PRODUCT, bytes: PHONE_JPEG, alt: '  Hoodie gris,  delante ', supabaseUrl: 'https://abc.supabase.co', storage, rpc, uuid: () => NAME } };
  };

  it('sube la foto recodificada (WebP, sin metadatos) con nombre generado y guarda URL, alt y tamaño', async () => {
    const { storage, rpc, input } = setup();
    const r = await uploadProductImage(input);
    const url = `https://abc.supabase.co/storage/v1/object/public/productos/${PRODUCT}/${NAME}.webp`;
    expect(r).toEqual({ ok: true, id: 'img-1', url });
    expect(storage.upload).toHaveBeenCalledWith(`${PRODUCT}/${NAME}.webp`, expect.any(Uint8Array), { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
    const sent = storage.upload.mock.calls[0]![1];
    expect((await sharp(sent).metadata()).exif).toBeUndefined();
    expect(text(sent)).not.toContain('PhoneCo');
    expect(rpc).toHaveBeenCalledWith('admin_product_image_add', { p_product: PRODUCT, p_url: url, p_alt: 'Hoodie gris, delante', p_width: 200, p_height: 300 });
  });

  it('rechaza antes de subir: sin alt, vacío, más de 4 MB, tipo falso, imagen rota, pieza rara o Supabase sin https', async () => {
    const cases: [Partial<ReturnType<typeof setup>['input']>, string][] = [
      [{ alt: '   ' }, 'alt_required'], [{ alt: 'x'.repeat(201) }, 'alt_required'], [{ bytes: new Uint8Array() }, 'image_missing'],
      [{ bytes: new Uint8Array(MAX_IMAGE_BYTES + 1) }, 'image_too_big'], [{ bytes: SVG }, 'image_type'], [{ bytes: HEIC }, 'image_type'],
      [{ bytes: JPEG }, 'image_unreadable'], [{ bytes: WEBP }, 'image_unreadable'],
      [{ productId: 'x' }, 'unknown_product'], [{ supabaseUrl: 'http://abc.supabase.co' }, 'storage_not_configured'], [{ supabaseUrl: undefined }, 'storage_not_configured'],
    ];
    for (const [o, error] of cases) {
      const { storage, rpc, input } = setup();
      expect(await uploadProductImage({ ...input, ...o }), error).toEqual({ ok: false, error });
      expect(storage.upload).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    }
    expect(MAX_IMAGE_BYTES).toBe(4 * 1024 * 1024);
    // Una foto de 4 MB justos (relleno detrás de la imagen) sí pasa, y el relleno no se sube.
    const big = new Uint8Array(MAX_IMAGE_BYTES);
    big.set(PNG_IMG);
    const ok = setup();
    expect(await uploadProductImage({ ...ok.input, bytes: big })).toMatchObject({ ok: true });
    expect(ok.storage.upload.mock.calls[0]![1].length).toBeLessThan(10_000);
  });

  it('si Storage falla no se apunta nada; si la base dice que no, se borra el archivo subido', async () => {
    const a = setup();
    a.storage.upload.mockResolvedValueOnce({ error: { message: 'new row violates row-level security policy' } } as never);
    expect(await uploadProductImage(a.input)).toEqual({ ok: false, error: 'upload_error' });
    expect(a.rpc).not.toHaveBeenCalled();
    const b = setup('too_many_images');
    expect(await uploadProductImage(b.input)).toEqual({ ok: false, error: 'too_many_images' });
    expect(b.storage.remove).toHaveBeenCalledWith([`${PRODUCT}/${NAME}.webp`]);
  });

  it('quitar: primero la base (que devuelve la URL) y luego el archivo del bucket', async () => {
    const url = `https://abc.supabase.co/storage/v1/object/public/productos/${PRODUCT}/${NAME}.webp`;
    const storage = { upload: vi.fn(), remove: vi.fn(async () => ({ error: null })) };
    const rpc = vi.fn(async () => ({ data: url, error: null }));
    expect(await removeProductImage({ id: NAME, supabaseUrl: 'https://abc.supabase.co', storage, rpc })).toEqual({ ok: true, fileRemoved: true });
    expect(rpc).toHaveBeenCalledWith('admin_product_image_remove', { p_id: NAME });
    expect(storage.remove).toHaveBeenCalledWith([`${PRODUCT}/${NAME}.webp`]);
    const other = vi.fn(async () => ({ data: 'https://otra.web/x.webp', error: null }));
    expect(await removeProductImage({ id: NAME, supabaseUrl: 'https://abc.supabase.co', storage, rpc: other })).toEqual({ ok: true, fileRemoved: false });
    const denied = vi.fn(async () => ({ data: null, error: { message: 'forbidden' } }));
    expect(await removeProductImage({ id: NAME, supabaseUrl: 'https://abc.supabase.co', storage, rpc: denied })).toEqual({ ok: false, error: 'forbidden' });
    expect(await removeProductImage({ id: 'x', supabaseUrl: 'https://abc.supabase.co', storage, rpc })).toEqual({ ok: false, error: 'unknown_image' });
  });
});

describe('modo demo', () => {
  it('las piezas del diseño, con sus KPIs calculados y sin inventar', () => {
    const m = demoMarket();
    expect(m.pieces.map((p) => p.name)).toEqual(['Hoodie Organic Fusion', 'Camiseta Sweet Temptation', 'Pañuelo Organic Fusion', 'Gorro Organic Fusion',
      'Lámina Sweet Temptation', 'Chaqueta Sweet Temptation', 'Bolso Sweet Temptation']);
    expect(m.kpis).toEqual(marketKpis(m.pieces, m.rate_cents));
    expect(tabCounts(m.pieces)).toEqual({ market: 5, out: 1, draft: 1, all: 7 });
    expect(m.pieces.map((p) => pieceState(p))).toEqual(['last', 'ok', 'out', 'ok', 'ok', 'last', 'draft']);
    expect(stockSummary(m.pieces[0]!)).toBe('S 2 · M 1 · L 3');
    expect(m.pieces.find((p) => p.cost)!.slug).toBe('hoodie-organic-fusion');
    expect(JSON.stringify(m)).toContain('TODO-MATERIAL');
  });
  it('la ficha del diseño: Hoodie Organic Fusion con sus tallas, reservas y vendidas', () => {
    const d = demoPiece('hoodie-organic-fusion')!;
    expect(d.piece!.variants.map((v) => [v.sku, v.stock, v.held, v.sold])).toEqual([['OF-HOO-S', 2, 0, 2], ['OF-HOO-M', 1, 0, 3], ['OF-HOO-L', 3, 1, 0]]);
    expect(d.piece!.cost).toEqual({ materials_cents: 2100, minutes: 150, packaging_cents: 250 });
    expect(demoPiece('no-existe')).toBeNull();
    expect(demoPiece(null)!.piece).toBeNull();
  });
});
