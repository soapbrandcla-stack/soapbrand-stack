/* Formularios del Market → datos para las funciones admin_product* / admin_variant_save / admin_stock_adjust. Puro y probado. */
import { euroInput } from '@/modules/crm/forms';
import { EDITIONS, slugify, type Edition } from './domain';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const line = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
/** Texto largo: conserva los saltos de línea, quita espacios sobrantes al principio y al final. */
const block = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** Horas escritas a mano («2,5», «2.5», «3») → minutos enteros. null si no se entiende. */
export function hoursToMinutes(raw: string): number | null {
  const v = raw.trim().replace(/\s*h$/i, '').replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(v)) return null;
  const m = Math.round(Number(v) * 60);
  return m <= 100_000 ? m : null;
}

export type PieceData = {
  slug: string; name: string; drop_id: string; artwork_id: string; support_id: string; edition: Edition; edition_size: number;
  description: string; care: string; show_left: boolean;
  cost?: { materials_cents: number; minutes: number; packaging_cents: number } | null;
};
export type FormResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Ficha + coste. El coste es opcional: los tres campos vacíos = sin coste
 * («Sin coste»); si hay alguno, los tres deben entenderse (packaging vacío = 0).
 */
export function readPiece(f: FormData): FormResult<PieceData> {
  const name = line(f, 'nombre', 120);
  if (!name) return { ok: false, error: 'invalid_name' };
  // Sin URL escrita, sale del nombre («Hoodie Organic Fusion» → «hoodie-organic-fusion»).
  const slug = line(f, 'slug', 80).toLowerCase() || slugify(name);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 3) return { ok: false, error: 'invalid_slug' };
  const [drop_id, artwork_id, support_id] = ['coleccion', 'arte', 'soporte'].map((k) => line(f, k, 36));
  if (![drop_id, artwork_id, support_id].every((x) => UUID.test(x!))) return { ok: false, error: 'invalid_reference' };
  const edition = line(f, 'tirada', 20) as Edition;
  if (!EDITIONS.includes(edition)) return { ok: false, error: 'invalid_edition' };
  const size = edition === 'unica' ? 1 : Number(line(f, 'unidades', 5));
  if (!Number.isInteger(size) || size < 1 || size > 9999) return { ok: false, error: 'invalid_edition' };
  const description = block(f, 'descripcion', 2001), care = line(f, 'cuidados', 501);
  if (description.length > 2000 || care.length > 500) return { ok: false, error: 'text_too_long' };

  const data: PieceData = {
    slug, name, drop_id: drop_id!, artwork_id: artwork_id!, support_id: support_id!, edition, edition_size: size,
    description, care, show_left: f.get('quedan') === '1',
  };
  if (f.get('con_coste') === '1') {
    const [mat, hrs, pack] = [line(f, 'materiales', 20), line(f, 'horas', 10), line(f, 'packaging', 20)];
    if (!mat && !hrs && !pack) data.cost = null;
    else {
      const materials = euroInput(mat || '0'), minutes = hoursToMinutes(hrs || '0'), packaging = euroInput(pack || '0');
      if (materials == null || minutes == null || packaging == null || materials > 10_000_000 || packaging > 1_000_000) return { ok: false, error: 'invalid_cost' };
      data.cost = { materials_cents: materials, minutes, packaging_cents: packaging };
    }
  }
  return { ok: true, data };
}

export type VariantData = { options: Record<string, string>; sku: string; price_cents: number; stock?: number; active?: boolean };

/** Talla: una casilla por opción del soporte («opcion_talla», «opcion_medida»…), SKU, precio y, en el alta, stock inicial. */
export function readVariant(f: FormData, keys: string[], creating: boolean): FormResult<VariantData> {
  const options: Record<string, string> = {};
  for (const k of keys) {
    const v = line(f, `opcion_${k}`, 40);
    if (!v) return { ok: false, error: 'invalid_options' };
    options[k] = v;
  }
  const sku = line(f, 'sku', 60).toUpperCase();
  if (!/^[A-Z0-9ÑÁÉÍÓÚÜ][A-Z0-9ÑÁÉÍÓÚÜ×._-]{1,59}$/.test(sku)) return { ok: false, error: 'invalid_sku' };
  const price = euroInput(line(f, 'precio', 20));
  if (price == null || price <= 0 || price > 10_000_000) return { ok: false, error: 'invalid_price' };
  const data: VariantData = { options, sku, price_cents: price };
  if (creating) {
    const raw = line(f, 'stock', 6) || '0';
    if (!/^\d{1,5}$/.test(raw)) return { ok: false, error: 'invalid_adjust' };
    data.stock = Number(raw);
  } else {
    data.active = f.get('activa') === '1';
  }
  return { ok: true, data };
}

export type AdjustData = { variant: string; mode: 'delta' | 'set'; value: number; reason: string };

/** «Ajustar stock»: sumar/restar (+3, −2) o dejar en un valor, siempre con motivo. */
export function readAdjust(f: FormData): FormResult<AdjustData> {
  const variant = line(f, 'talla', 36);
  if (!UUID.test(variant) && !/^v-[a-z0-9-]+$/.test(variant)) return { ok: false, error: 'unknown_variant' };
  const mode = line(f, 'modo', 10) === 'set' ? 'set' : 'delta';
  const raw = line(f, 'cantidad', 8).replace(/^−/, '-').replace(/^\+/, '');
  if (!/^-?\d{1,5}$/.test(raw)) return { ok: false, error: 'invalid_adjust' };
  const value = Number(raw);
  if (mode === 'set' && value < 0) return { ok: false, error: 'invalid_adjust' };
  if (mode === 'delta' && value === 0) return { ok: false, error: 'invalid_adjust' };
  const reason = line(f, 'motivo', 200);
  if (reason.length < 3) return { ok: false, error: 'adjust_reason' };
  return { ok: true, data: { variant, mode, value, reason } };
}
