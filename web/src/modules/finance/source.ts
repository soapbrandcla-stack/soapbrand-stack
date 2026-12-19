/*
 * Lecturas de Finanzas (solo el dueño): Supabase (sesión del usuario y funciones
 * admin_finance, admin_expenses y admin_finance_export) o, en modo demo, las
 * cifras del diseño (Finanzas.dc.html). Las cuentas se hacen en domain.ts.
 */
import { isDemo } from '@/modules/catalog/source';
import { madridToday } from '@/modules/workshop/domain';
import { supabaseUser } from '@/lib/supabase-server';
import { DEMO_TODAY, demoFacts, demoFinance } from './demo';
import { buildFinance, factsRange, inRange, marginSummary, type Expense, type FinanceFacts, type FinanceView, type Period, type Range } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** Hoy (día de Madrid), o el de la demo. */
export const financeToday = () => (isDemo() ? DEMO_TODAY : madridToday(new Date()));

export async function getFinance(p: Period): Promise<FinanceView> {
  if (isDemo()) return demoFinance(p);
  const r = factsRange(p);
  return buildFinance(await rpc<FinanceFacts>('admin_finance', { p_from: r.from, p_to: r.to }), p);
}

export async function listExpenses(r: Range): Promise<Expense[]> {
  if (isDemo()) return [];
  return rpc<Expense[]>('admin_expenses', { p_from: r.from, p_to: r.to });
}

/** CSV de la gestoría: la base comprueba que es el dueño y lo apunta en el registro. */
export async function exportFinance(r: Range): Promise<FinanceFacts> {
  if (isDemo()) {
    const f = demoFacts();
    return { ...f, orders: f.orders.filter((o) => inRange(o.paid_on, r)) };
  }
  return rpc<FinanceFacts>('admin_finance_export', { p_from: r.from, p_to: r.to });
}

/** «Margen medio» del Inicio (mes en curso, solo el dueño). En demo, el 58 % del canvas de Inicio. */
export async function homeMargin(): Promise<ReturnType<typeof marginSummary>> {
  if (isDemo()) return { marginBp: 5800, sales: 0, uncosted: 0 };
  const today = madridToday(new Date());
  const [y, m] = today.split('-').map(Number) as [number, number];
  const r = { from: `${today.slice(0, 7)}-01`, to: m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01` };
  return marginSummary(await rpc<FinanceFacts>('admin_finance', { p_from: r.from, p_to: r.to }), r);
}
