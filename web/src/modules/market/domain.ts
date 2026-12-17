/*
 * Market y stock del panel (pantallas 04 y 05): estado de cada pieza, pestañas,
 * KPIs, tirada, stock por talla y margen. Puro y probado. Los hechos los da la
 * base (admin_market / admin_product); las reglas viven aquí y, para los KPIs,
 * también en SQL (private.market_kpis), con un test que comprueba que dicen lo mismo.
 */
import { margin, productionCents, type Margin } from '@/modules/finance/margin';
import type { Role } from '@/modules/panel/roles';

export type PieceStatus = 'draft' | 'published' | 'hidden';
export type Edition = 'unica' | 'limitada' | 'numerada';
export const EDITIONS: readonly Edition[] = ['limitada', 'unica', 'numerada'];
export const EDITION_LABEL: Record<Edition, string> = { unica: 'Pieza única', limitada: 'Edición limitada', numerada: 'Numerada' };

export type MarketVariant = {
  id: string; sku: string; options: Record<string, string>; label: string; price_cents: number;
  stock: number; held: number; sold: number; active: boolean;
};
export type PieceCost = { materials_cents: number; minutes: number; packaging_cents: number };
export type DropRef = { id: string; slug: string; number: string; name: string };
export type SupportRef = { id: string; slug: string; name: string; category: string; options: string[] };
export type ArtworkRef = { id: string; slug: string; name: string };

export type PieceFacts = {
  id: string; slug: string; name: string; status: PieceStatus; active: boolean;
  edition: Edition | null; edition_size: number | null; show_left: boolean;
  description: string; care: string; updated_at: string;
  drop: DropRef & { open: boolean; visible: boolean };
  support: SupportRef;
  /** null solo en los datos de ejemplo (el diseño no dice el arte). */
  artwork: ArtworkRef | null;
  cost: PieceCost | null;
  image: { url: string; alt: string; width?: number | null; height?: number | null } | null;
  images_count: number;
  variants: MarketVariant[];
};
export type PieceImage = { id: string; url: string; alt: string; position: number; width?: number | null; height?: number | null };
export type StockMovement = { at: string; sku: string; delta: number; stock_after: number; reason: string; actor: string | null };
export type PieceDetail = PieceFacts & { images: PieceImage[]; movements: StockMovement[] };

export type MarketKpis = {
  market_pieces: number; market_units: number; market_value_cents: number;
  costed_pieces: number; tied_cost_cents: number | null; last_unit_pieces: number;
};
export type MarketOptions = { drops: DropRef[]; supports: SupportRef[]; artworks: ArtworkRef[]; rate_cents: number };
export type MarketList = MarketOptions & { pieces: PieceFacts[]; kpis: MarketKpis };
export type PieceForm = MarketOptions & { piece: PieceDetail | null };

export const canWriteMarket = (r: Role) => r === 'dueno' || r === 'tienda';

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
export type PieceState = 'ok' | 'last' | 'soon' | 'out' | 'draft' | 'hidden';

export const STATE_LABEL: Record<PieceState, string> = {
  ok: 'Visible', last: 'Última unidad', soon: 'Publicada · drop sin abrir', out: 'Agotada · en Archivo', draft: 'Borrador', hidden: 'Despublicada',
};
export const STATE_CHIP: Record<PieceState, string> = { ok: 'is-ok', last: 'is-warn', soon: '', out: '', draft: '', hidden: '' };

/** Disponible = stock − reservas vivas (pagos a medias), nunca negativo. */
export const availableOf = (v: Pick<MarketVariant, 'stock' | 'held'>) => Math.max(0, v.stock - v.held);
const live = (p: Pick<PieceFacts, 'variants'>) => p.variants.filter((v) => v.active);
export const piecesLeft = (p: Pick<PieceFacts, 'variants'>) => live(p).reduce((a, v) => a + availableOf(v), 0);

/**
 * Dónde está una pieza. «En el Market» = lo que la tienda vende ahora (publicada,
 * drop abierto y algo disponible). Agotada = publicada sin nada disponible: la
 * tienda la pasa sola al Archivo (src/modules/catalog/market.ts).
 */
export function pieceState(p: Pick<PieceFacts, 'status' | 'active' | 'drop' | 'variants'>): PieceState {
  if (p.status === 'draft') return 'draft';
  if (p.status === 'hidden' || !p.active) return 'hidden';
  if (piecesLeft(p) === 0) return 'out';
  if (!p.drop.open) return 'soon';
  return live(p).some((v) => availableOf(v) === 1) ? 'last' : 'ok';
}

/**
 * ¿Se puede publicar? null si sí; si no, el código de error (los mismos que
 * admin_product_publish en SQL). Una publicada ya está: «Publicar cambios» solo guarda.
 * Sin stock en ninguna talla activa no se publica: la tienda la pondría en el
 * Archivo sellada «VENDIDA» sin haber vendido nada. Lo que se agotó vendiendo sí.
 */
export function publishBlocker(p: Pick<PieceFacts, 'status' | 'active' | 'edition' | 'variants'>): 'publish_incomplete' | 'publish_no_stock' | null {
  if (!p.edition || !live(p).length) return 'publish_incomplete';
  if (p.status === 'published' && p.active) return null;
  if (!live(p).some((v) => v.stock > 0) && !p.variants.some((v) => v.sold > 0)) return 'publish_no_stock';
  return null;
}

export const MARKET_TABS: readonly { key: string; label: string; states: PieceState[] }[] = [
  { key: 'market', label: 'En el Market', states: ['ok', 'last'] },
  { key: 'out', label: 'Agotadas', states: ['out'] },
  { key: 'draft', label: 'Borradores', states: ['draft', 'hidden'] },
  { key: 'all', label: 'Todas', states: ['ok', 'last', 'soon', 'out', 'draft', 'hidden'] },
];

export function filterPieces(pieces: PieceFacts[], tab: string, drop = ''): PieceFacts[] {
  const t = MARKET_TABS.find((x) => x.key === tab) ?? MARKET_TABS[0]!;
  return pieces.filter((p) => t.states.includes(pieceState(p)) && (!drop || p.drop.id === drop || p.drop.slug === drop));
}

export function tabCounts(pieces: PieceFacts[], drop = ''): Record<string, number> {
  return Object.fromEntries(MARKET_TABS.map((t) => [t.key, filterPieces(pieces, t.key, drop).length]));
}

/** Mismo cálculo que private.market_kpis() en la migración del Market. */
export function marketKpis(pieces: PieceFacts[], rateCents: number): MarketKpis {
  const market = pieces.filter((p) => ['ok', 'last'].includes(pieceState(p)));
  const costed = market.filter((p) => p.cost);
  return {
    market_pieces: market.length,
    market_units: market.reduce((a, p) => a + piecesLeft(p), 0),
    market_value_cents: market.reduce((a, p) => a + live(p).reduce((b, v) => b + availableOf(v) * v.price_cents, 0), 0),
    costed_pieces: costed.length,
    tied_cost_cents: costed.length
      ? costed.reduce((a, p) => a + piecesLeft(p) * productionCents({ materialsCents: p.cost!.materials_cents, minutes: p.cost!.minutes, packagingCents: p.cost!.packaging_cents }, rateCents), 0)
      : null,
    last_unit_pieces: market.filter((p) => pieceState(p) === 'last').length,
  };
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------
/** «Pieza única», «Edición de 12», «Numerada 20» (como el diseño). */
export function runLabel(edition: Edition | null, size: number | null): string {
  if (edition === 'unica') return 'Pieza única';
  if (edition === 'limitada' && size) return `Edición de ${size}`;
  if (edition === 'numerada' && size) return `Numerada ${size}`;
  return 'Sin tirada';
}

/** «S 2 · M 0 · L 3» (stock de cada talla activa) o «—» si no queda nada (como el diseño). */
export function stockSummary(p: Pick<PieceFacts, 'variants'>): string {
  const vs = live(p);
  return vs.some((v) => v.stock > 0) ? vs.map((v) => `${v.label || 'Única'} ${v.stock}`).join(' · ') : '—';
}

export const CATEGORY_LABEL: Record<string, string> = { prenda: 'Prenda', accesorio: 'Accesorio', arte: 'Arte', textil: 'Textil' };

/** Tallas con una sola unidad disponible: «Última unidad en M». */
export function lastUnitSizes(p: Pick<PieceFacts, 'variants'>): string[] {
  return live(p).filter((v) => availableOf(v) === 1).map((v) => v.label || 'Única');
}

/** Precio de la tarjeta: el más bajo de las tallas activas (o de todas si no hay activas). */
export function fromPrice(p: Pick<PieceFacts, 'variants'>): number | null {
  const vs = live(p).length ? live(p) : p.variants;
  return vs.length ? Math.min(...vs.map((v) => v.price_cents)) : null;
}

export const severalPrices = (p: Pick<PieceFacts, 'variants'>) => new Set(live(p).map((v) => v.price_cents)).size > 1;

/** Margen por unidad con el precio más bajo; null si falta coste o precio («Sin coste»). */
export function pieceMargin(p: Pick<PieceFacts, 'variants' | 'cost'>, rateCents: number): Margin | null {
  const price = fromPrice(p);
  if (!p.cost || !price) return null;
  return margin(price, { materialsCents: p.cost.materials_cents, minutes: p.cost.minutes, packagingCents: p.cost.packaging_cents }, { rateCents });
}

/** «Drop 02 · Sweet Temptation». */
export const dropLabel = (d: Pick<DropRef, 'number' | 'name'>) => `Drop ${d.number} · ${d.name}`;

/** «2,5 h» a partir de minutos. */
export function hoursLabel(minutes: number): string {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, '').replace('.', ',')} h`;
}

/** «Nombre de la pieza» → «nombre-de-la-pieza» (sin tildes ni signos). */
export function slugify(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ñ/g, 'n')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}
