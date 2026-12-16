import { describe, expect, it } from 'vitest';
import { CatalogView } from '@/modules/catalog/view';
import { seedData } from '@/modules/catalog/seed-source';
import { archiveItems, marketItems, unitsLabel, watchers } from '@/modules/catalog/market';

const NOW = new Date('2026-11-15T12:00:00Z');

describe('Market Expediente', () => {
  it('etiqueta de unidades', () => {
    expect(unitsLabel(1, 1)).toBe('1/1');
    expect(unitsLabel(3, 10)).toBe('QUEDAN 3/10');
    expect(unitsLabel(0, 5)).toBe('VENDIDA');
  });
  it('los que miran son estables y razonables', () => {
    expect(watchers('pieza')).toBe(watchers('pieza'));
    for (const s of ['a', 'hoodie-ajedrez-lavanderia', 'tee-pompa-repeat']) {
      expect(watchers(s)).toBeGreaterThanOrEqual(2);
      expect(watchers(s)).toBeLessThanOrEqual(14);
    }
  });
  it('el Market solo enseña lo que se puede comprar y lo agotado va al Archivo', () => {
    const data = seedData();
    const first = data.products.find((p) => data.variants.some((v) => v.productId === p.id))!;
    for (const v of data.variants) if (v.productId === first.id) v.available = 0;
    const view = new CatalogView(data, NOW);
    const market = marketItems(view);
    expect(market.length).toBeGreaterThan(0);
    expect(market.every((m) => m.left > 0 && view.purchasable(m.product))).toBe(true);
    expect(market.some((m) => m.product.id === first.id)).toBe(false);
    const archived = archiveItems(view).find((m) => m.product.id === first.id);
    if (view.products().some((p) => p.id === first.id)) expect(archived?.label).toBe('VENDIDA');
  });
  it('con el catálogo vacío no falla', () => {
    const view = new CatalogView({ drops: [], artworks: [], supports: [], products: [], variants: [] }, NOW);
    expect(marketItems(view)).toEqual([]);
    expect(archiveItems(view)).toEqual([]);
  });
});
