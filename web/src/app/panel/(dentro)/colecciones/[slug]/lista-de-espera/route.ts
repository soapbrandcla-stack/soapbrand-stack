/*
 * Exportar la lista de espera de un drop a CSV (datos personales): solo dueño y
 * tienda, solo quien dio su consentimiento, y la base lo apunta en el registro
 * (admin_waitlist_export). CSV a prueba de fórmulas, UTF-8 con BOM y punto y coma.
 */
import { madrid } from '@/modules/crm/domain';
import { canWriteDrops, crossSiteRequest, waitlistCsv } from '@/modules/drops/domain';
import { exportWaitlist, getDrop } from '@/modules/drops/source';
import { currentStaff } from '@/modules/panel/auth';

export const dynamic = 'force-dynamic';

const text = (body: string, status: number) => new Response(body, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (crossSiteRequest(req.headers.get('sec-fetch-site'))) return text('Exporta desde el panel.', 403);
  const me = await currentStaff();
  if (!me) return text('Sin sesión', 401);
  if (!canWriteDrops(me.role)) return text('Tu rol no puede exportar la lista de espera.', 403);
  const { slug } = await params;
  let rows;
  try {
    const drop = await getDrop(slug);
    if (!drop) return text('Ese drop no existe.', 404);
    rows = await exportWaitlist(drop.id);
  } catch (e) {
    console.error('panel: exportar lista de espera', (e as Error).message);
    return text('No se ha podido exportar.', /forbidden/.test((e as Error).message) ? 403 : 500);
  }
  const d = madrid(new Date());
  const name = `lista-de-espera-${slug}-${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}.csv`;
  return new Response(waitlistCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
