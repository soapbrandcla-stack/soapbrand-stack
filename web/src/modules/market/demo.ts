/*
 * Market de EJEMPLO del panel (diseño «Back-office y CRM», pantallas 04 y 05).
 * Solo en modo demo, sin Supabase: nada se guarda. Piezas, tiradas, stock por
 * talla, precios y estados salen del canvas (Market.dc.html); la ficha de la
 * Hoodie (SKU, reservas, vendidas y coste) de Pieza.dc.html; soportes y artes,
 * de src/data/seed.ts. Lo que el diseño no da va como TODO-MATERIAL: ni
 * descripciones, ni artes, ni fotos inventadas (sin foto, «Foto pendiente»).
 * Los márgenes del canvas no se copian: se calculan con el coste (solo la Hoodie tiene).
 */
import { SEED } from '@/data/seed';
import { marketKpis, type Edition, type MarketList, type MarketVariant, type PieceFacts, type PieceForm, type SupportRef } from './domain';

const TODO = 'TODO-MATERIAL';
const UPDATED = '2026-12-15T18:00:00+01:00';

const DROPS = [
  { id: 'd-organic-fusion', slug: 'organic-fusion', number: '01', name: 'Organic Fusion' },
  { id: 'd-sweet-temptation', slug: 'sweet-temptation', number: '02', name: 'Sweet Temptation' },
];
const support = (slug: string): SupportRef => {
  const s = SEED.supports.find((x) => x.slug === slug)!;
  return { id: s.id, slug: s.slug, name: s.name, category: s.category, options: s.options };
};
// Chaqueta y bolso no tienen soporte en la semilla: se dice, no se inventa.
const TODO_SUPPORT = (category: string): SupportRef => ({ id: `todo-${category}`, slug: 'todo-material', name: TODO, category, options: ['talla'] });

type Size = [label: string, stock: number, sku?: string, held?: number, sold?: number];
type Row = [slug: string, name: string, drop: 0 | 1, support: SupportRef, edition: Edition, size: number, sizes: Size[], price: number, status: PieceFacts['status']];

const ROWS: Row[] = [
  ['hoodie-organic-fusion', 'Hoodie Organic Fusion', 0, support('hoodie'), 'limitada', 12,
    [['S', 2, 'OF-HOO-S', 0, 2], ['M', 1, 'OF-HOO-M', 0, 3], ['L', 3, 'OF-HOO-L', 1, 0]], 12400, 'published'],
  ['camiseta-sweet-temptation', 'Camiseta Sweet Temptation', 1, support('tee'), 'limitada', 20, [['S', 4], ['M', 6], ['L', 5]], 6500, 'published'],
  ['panuelo-organic-fusion', 'Pañuelo Organic Fusion', 0, support('panuelo'), 'unica', 1, [['90 × 90', 0, 'OF-PAN-001']], 7800, 'published'],
  ['gorro-organic-fusion', 'Gorro Organic Fusion', 0, support('gorro'), 'limitada', 15, [['Única', 7]], 4700, 'published'],
  ['lamina-sweet-temptation', 'Lámina Sweet Temptation', 1, support('lamina'), 'numerada', 20, [['A3', 13]], 4500, 'published'],
  ['chaqueta-sweet-temptation', 'Chaqueta Sweet Temptation', 1, TODO_SUPPORT('prenda'), 'unica', 1, [['M', 1]], 29000, 'published'],
  // Borrador sin precio en el diseño ([PRECIO]): sin tallas todavía.
  ['bolso-sweet-temptation', 'Bolso Sweet Temptation', 1, TODO_SUPPORT('accesorio'), 'limitada', 6, [], 0, 'draft'],
];

function piece([slug, name, drop, sup, edition, size, sizes, price, status]: Row, i: number): PieceFacts {
  const key = sup.options[0] ?? 'talla';
  const variants: MarketVariant[] = sizes.map(([label, stock, sku, held, sold], j) => ({
    id: `v-${i + 1}-${j + 1}`, sku: sku ?? TODO, options: { [key]: label }, label, price_cents: price, stock, held: held ?? 0, sold: sold ?? 0, active: true,
  }));
  return {
    id: `p-${i + 1}`, slug, name, status, active: true, edition, edition_size: size, show_left: true,
    description: TODO, care: slug === 'hoodie-organic-fusion' ? `${TODO} · lavar a 30 °C del revés` : TODO, updated_at: UPDATED,
    drop: { ...DROPS[drop]!, open: true, visible: true }, support: sup, artwork: null,
    cost: slug === 'hoodie-organic-fusion' ? { materials_cents: 2100, minutes: 150, packaging_cents: 250 } : null,
    image: null, images_count: 0, variants,
  };
}

const PIECES = ROWS.map(piece);
const RATE = 1200;
const OPTIONS = () => ({
  drops: DROPS,
  supports: [...SEED.supports.map((s) => support(s.slug)), TODO_SUPPORT('prenda'), TODO_SUPPORT('accesorio')],
  artworks: SEED.artworks.map((a) => ({ id: a.id, slug: a.slug, name: a.name })),
  rate_cents: RATE,
});

export function demoMarket(): MarketList {
  const pieces = structuredClone(PIECES);
  return { ...OPTIONS(), pieces, kpis: marketKpis(pieces, RATE) };
}

/** Ficha de ejemplo por slug; con null, las listas para «Nueva pieza». */
export function demoPiece(slug: string | null): PieceForm | null {
  if (slug === null) return { ...OPTIONS(), piece: null };
  const p = PIECES.find((x) => x.slug === slug);
  return p ? { ...OPTIONS(), piece: { ...structuredClone(p), images: [], movements: [] } } : null;
}
