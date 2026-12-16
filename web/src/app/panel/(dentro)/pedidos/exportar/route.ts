/*
 * Exportar pedidos a CSV (datos personales): solo dueño y tienda, y la base lo
 * apunta en el registro (admin_orders_export). CSV seguro contra fórmulas,
 * UTF-8 con BOM y punto y coma (Excel en español).
 */
import { madrid } from '@/modules/crm/domain';
import { canWriteOrders, ordersCsv, parseOrderIds, TABS } from '@/modules/orders/domain';
import { exportOrders } from '@/modules/orders/source';
import { currentStaff } from '@/modules/panel/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const me = await currentStaff();
  if (!me) return new Response('Sin sesión', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (!canWriteOrders(me.role)) return new Response('Tu rol no puede exportar pedidos.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const url = new URL(req.url);
  const estado = url.searchParams.get('estado') ?? 'todos';
  const tab = TABS.some((t) => t.key === estado) ? estado : 'todos';
  const q = (url.searchParams.get('q') ?? '').slice(0, 120);
  let rows;
  try {
    // Con pedidos marcados, solo esos; sin marcar, la lista filtrada.
    const ids = parseOrderIds(url.searchParams.getAll('ids'));
    rows = await exportOrders({ ids: ids.length ? ids : null, tab, q, purpose: 'csv' });
  } catch (e) {
    console.error('panel: exportar pedidos', (e as Error).message);
    return new Response('No se ha podido exportar.', { status: /forbidden/.test((e as Error).message) ? 403 : 500, headers: { 'Cache-Control': 'no-store' } });
  }
  const d = madrid(new Date());
  const name = `pedidos-${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}.csv`;
  return new Response(ordersCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
