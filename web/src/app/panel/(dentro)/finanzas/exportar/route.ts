/*
 * Exportar para la gestoría (CSV): solo el dueño, y la base lo apunta en el
 * registro (admin_finance_export). Ingresos y gastos del periodo con base, IVA
 * y total; a prueba de fórmulas, UTF-8 con BOM y punto y coma (Excel en español).
 */
import { financeCsv, parsePeriod } from '@/modules/finance/domain';
import { exportFinance, financeToday } from '@/modules/finance/source';
import { canSee, currentStaff } from '@/modules/panel/auth';

export const dynamic = 'force-dynamic';

const plain = (text: string, status: number) => new Response(text, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });

export async function GET(req: Request) {
  const me = await currentStaff();
  if (!me) return plain('Sin sesión', 401);
  if (!canSee(me.role, 'finanzas')) return plain('Finanzas es solo del dueño.', 403);
  const url = new URL(req.url);
  const p = parsePeriod(url.searchParams.get('periodo') ?? undefined, url.searchParams.get('ref') ?? undefined, financeToday());
  let csv: string;
  try {
    csv = financeCsv(await exportFinance(p), p);
  } catch (e) {
    console.error('panel: exportar finanzas', (e as Error).message);
    return plain('No se ha podido exportar.', /forbidden/.test((e as Error).message) ? 403 : 500);
  }
  const tag = p.kind === 'mes' ? p.ref : p.kind === 'trimestre' ? `${p.from.slice(0, 4)}-T${Math.floor(Number(p.from.slice(5, 7)) / 3) + 1}` : p.from.slice(0, 4);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="gestoria-${tag}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
