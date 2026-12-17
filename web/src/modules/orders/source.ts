/*
 * Lecturas de pedidos: Supabase (sesión del usuario y funciones admin_order*)
 * o, en modo demo, los pedidos de ejemplo del diseño.
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { demoExport, demoOrder, demoOrders, demoSales } from './demo';
import type { ExportRow, OrderDetail, OrdersList } from './domain';
import { buildSales, type HomeSales, type SalesDays } from './sales';

export async function ordersRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const tabArg = (tab: string) => (tab === 'todos' ? null : tab);
const queryArg = (q: string) => q.trim().slice(0, 120) || null;

// Una consulta por petición aunque la pidan el layout (contador del menú) y la página.
export const listOrders = cache(async (tab = 'todos', q = ''): Promise<OrdersList> =>
  isDemo() ? demoOrders(tab, q) : ordersRpc<OrdersList>('admin_orders', { p_status: tabArg(tab), p_query: queryArg(q) }));

export async function getOrder(number: number): Promise<OrderDetail | null> {
  if (isDemo()) return demoOrder(number);
  return ordersRpc<OrderDetail | null>('admin_order', { p_number: number });
}

/** Datos personales para CSV o etiquetas: la base comprueba el rol y lo apunta en el registro. */
export async function exportOrders(opts: { ids?: string[] | null; tab?: string; q?: string; purpose: 'csv' | 'etiquetas' }): Promise<ExportRow[]> {
  const tab = opts.tab ?? 'todos', q = opts.q ?? '';
  if (isDemo()) {
    const rows = demoExport(opts.ids?.length ? opts.ids : null, tab, q);
    // Como la base: etiquetas sin selección, solo lo que está por enviar.
    return opts.purpose === 'etiquetas' && !opts.ids?.length ? rows.filter((r) => r.status === 'paid' || r.status === 'preparing') : rows;
  }
  return ordersRpc<ExportRow[]>('admin_orders_export', {
    p_ids: opts.ids?.length ? opts.ids : null, p_status: tabArg(tab), p_query: queryArg(q), p_purpose: opts.purpose,
  });
}

/** «Ventas» del Inicio (dueño y tienda): cobrado por día, neto de reembolsos, y customs cobrados. */
export async function homeSales(): Promise<HomeSales> {
  if (isDemo()) return demoSales();
  return buildSales(await ordersRpc<SalesDays>('admin_home_sales'));
}
