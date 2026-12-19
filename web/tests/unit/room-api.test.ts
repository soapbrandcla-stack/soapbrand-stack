/*
 * GET /api/room: lo que la lavandería pixel necesita, con las tarifas de envío
 * configuradas en Ajustes (las mismas que enseña la tienda: shopShipping).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/catalog/source', () => ({ getCatalog: async () => ({}) }));
vi.mock('@/modules/catalog/room', async (orig) => ({ ...(await orig<typeof import('@/modules/catalog/room')>()), roomData: () => ({ washers: [], items: [], artworks: [] }) }));
vi.mock('@/modules/settings/shop', async () => {
  const { rateTable } = await import('@/modules/settings/domain');
  return { shopShipping: async () => rateTable({ peninsulaCents: 550, freeFromCents: 12000, balearesCents: 890 }) };
});

const { GET } = await import('@/app/api/room/route');

describe('/api/room', () => {
  it('lleva las tarifas de envío configuradas', async () => {
    const r = await GET();
    expect(await r.json()).toEqual({ washers: [], items: [], artworks: [], shipping: { peninsulaCents: 550, freeFromCents: 12000, balearesCents: 890 } });
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});
