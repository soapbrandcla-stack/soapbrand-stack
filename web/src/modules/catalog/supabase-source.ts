/* Catálogo real: Supabase con la clave pública (RLS y la vista dejan ver solo lo publicado). */
import { createClient } from '@supabase/supabase-js';
import type { Artwork, Drop, Product, Support } from './domain';
import type { CatalogData } from './view';

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const dim = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

export type CatalogRows = { drops: Row[]; artworks: Row[]; supports: Row[]; products: Row[]; variants: Row[]; catalog: Row[]; images: Row[] };

/** Filas tal cual las da la base (como anon) → datos del catálogo. Puro: lo usan la tienda y las pruebas. */
export function catalogFromRows(r: CatalogRows): CatalogData {
  const available = new Map(r.catalog.map((x) => [String(x.variant_id), Number(x.available)]));
  return {
    drops: r.drops.map((x): Drop => ({
      id: String(x.id), slug: String(x.slug), number: String(x.number), name: String(x.name), copy: String(x.copy ?? ''),
      draft: Boolean(x.draft), announceAt: s(x.announce_at), keyOpensAt: s(x.key_opens_at), opensAt: s(x.opens_at), archivedAt: s(x.archived_at),
    })),
    artworks: r.artworks.map((x): Artwork => ({
      id: String(x.id), slug: String(x.slug), name: String(x.name), kind: x.kind as Artwork['kind'], story: String(x.story ?? ''),
      pattern: x.pattern as Artwork['pattern'],
    })),
    supports: r.supports.map((x): Support => ({
      id: String(x.id), slug: String(x.slug), name: String(x.name), category: x.category as Support['category'],
      options: (x.options as string[]) ?? [], wear: (x.wear as Support['wear']) ?? null,
    })),
    products: r.products.map((x): Product => ({
      id: String(x.id), slug: String(x.slug), dropId: String(x.drop_id), artworkId: String(x.artwork_id), supportId: String(x.support_id),
      name: String(x.name), description: String(x.description ?? ''), care: String(x.care ?? ''), color: String(x.color ?? '#1a1a1e'),
      showLeft: x.show_left !== false,
      images: r.images.filter((i) => String(i.product_id) === String(x.id)).map((i) => ({
        url: String(i.url), alt: String(i.alt ?? ''), position: Number(i.position ?? 0), width: dim(i.width), height: dim(i.height),
      })),
    })),
    variants: r.variants.filter((x) => available.has(String(x.id))).map((x) => ({
      id: String(x.id), productId: String(x.product_id), sku: String(x.sku), options: (x.options as Record<string, string>) ?? {},
      priceCents: Number(x.price_cents), stock: Number(x.stock), available: available.get(String(x.id)) ?? 0,
    })),
  };
}

export async function supabaseData(url: string, anonKey: string): Promise<CatalogData> {
  const db = createClient(url, anonKey, { auth: { persistSession: false } });
  const read = async (table: string, columns = '*') => {
    const { data, error } = await db.from(table).select(columns);
    if (error) throw new Error(`catalog:${table}:${error.message}`);
    return (data ?? []) as unknown as Row[];
  };
  const [drops, artworks, supports, products, variants, catalog, images] = await Promise.all([
    read('drops'), read('artworks'), read('supports'), read('products'), read('variants'),
    read('catalog_variants', 'variant_id, available'), read('product_images', 'product_id, url, alt, position, width, height'),
  ]);
  return catalogFromRows({ drops, artworks, supports, products, variants, catalog, images });
}
