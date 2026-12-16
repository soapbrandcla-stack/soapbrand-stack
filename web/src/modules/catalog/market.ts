/* Market y Archivo de la web Expediente: qué se vende ahora y qué ya está archivado. Reglas puras. */
import type { Product } from './domain';
import type { CatalogView } from './view';

export type MarketItem = { product: Product; left: number; total: number; label: string };

/** «1/1» para una pieza única, «QUEDAN 3/10» para una tirada corta, «VENDIDA» si no queda nada. */
export function unitsLabel(left: number, total: number): string {
  if (left <= 0) return 'VENDIDA';
  if (total <= 1) return '1/1';
  return `QUEDAN ${left}/${total}`;
}

/** Gente «mirando» la pieza: decorativo y estable por pieza (2–14), sin datos de nadie. */
export function watchers(slug: string): number {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 2 + (h % 13);
}

function item(view: CatalogView, product: Product): MarketItem {
  const variants = view.variantsOf(product.id);
  const total = variants.reduce((s, v) => s + v.stock, 0);
  const left = view.available(product);
  return { product, left, total, label: unitsLabel(left, total) };
}

/** Lo que se puede comprar ahora, primero lo que menos queda. */
export function marketItems(view: CatalogView): MarketItem[] {
  return view.products()
    .filter((p) => view.purchasable(p))
    .map((p) => item(view, p))
    .sort((a, b) => a.left - b.left || a.product.name.localeCompare(b.product.name));
}

/** Lo agotado o de drops cerrados: va al Archivo con su sello. */
export function archiveItems(view: CatalogView): MarketItem[] {
  return view.products()
    .filter((p) => {
      const phase = view.phaseOf(view.drop(p.dropId));
      return view.available(p) === 0 || phase === 'archivo' || phase === 'agotado';
    })
    .map((p) => item(view, p));
}
