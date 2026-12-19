import { getCatalog } from '@/modules/catalog/source';
import { roomData, roomShipping } from '@/modules/catalog/room';
import { shopShipping } from '@/modules/settings/shop';

export const dynamic = 'force-dynamic';

/** La sala con su catálogo y las tarifas de envío de Ajustes (las mismas que enseña la tienda). */
export async function GET() {
  const [catalog, rates] = await Promise.all([getCatalog(), shopShipping()]);
  return Response.json({ ...roomData(catalog), shipping: roomShipping(rates) }, { headers: { 'cache-control': 'no-store' } });
}
