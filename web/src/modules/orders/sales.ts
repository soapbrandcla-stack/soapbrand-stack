/*
 * «Ventas» del Inicio a partir de los días que devuelve admin_home_sales:
 * por día de Madrid, lo cobrado en la tienda neto de reembolsos y lo cobrado
 * en customs. Puro y probado. El margen no se calcula aquí: es de Finanzas (src/modules/finance).
 */
export type SalesDay = { d: string; shop_cents: number; orders: number; customs_cents: number };
export type SalesDays = { today: string; days: SalesDay[] };

export type SalesRange = {
  bars: { label: string; cents: number }[];
  total: number;
  /** Reparto tienda / customs cobrados; null si no se sabe (demo). */
  shop: number | null; customs: number | null;
  caption: string; from: string;
};
export type RangeKey = '7d' | '30d' | '12m';
export const RANGES: readonly { key: RangeKey; label: string }[] = [{ key: '7d', label: '7 días' }, { key: '30d', label: '30 días' }, { key: '12m', label: '12 meses' }];

export type MonthCompare = {
  label: string; cents: number;
  prevLabel: string; prevShort: string; prevCents: number | null;
  /** Días del mes anterior con los que se compara (los mismos que van de este); null = mes entero (demo). */
  prevDays: number | null;
  deltaBp: number | null;
};
export type HomeSales = {
  today: { cents: number; orders: number; avgCents: number | null };
  month: MonthCompare;
  ranges: Record<RangeKey, SalesRange>;
};

export const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 86_400_000;

export function buildSales(input: SalesDays): HomeSales {
  const by = new Map(input.days.map((x) => [x.d, x]));
  const t0 = Date.parse(`${input.today}T00:00:00Z`);
  const [y, m, d] = input.today.split('-').map(Number) as [number, number, number];
  const sum = (from: string, to: string, k: 'shop_cents' | 'customs_cents' | 'orders') =>
    input.days.filter((x) => x.d >= from && x.d <= to).reduce((a, x) => a + x[k], 0);

  const today = by.get(input.today);
  const todayCents = today?.shop_cents ?? 0, todayOrders = today?.orders ?? 0;

  const monthStart = `${input.today.slice(0, 8)}01`;
  const prevY = m === 1 ? y - 1 : y, prevM = m === 1 ? 12 : m - 1;
  const prevLen = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
  const prevDays = Math.min(d, prevLen);
  const prevStart = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
  const prevEnd = `${prevY}-${String(prevM).padStart(2, '0')}-${String(prevDays).padStart(2, '0')}`;
  const cents = sum(monthStart, input.today, 'shop_cents') + sum(monthStart, input.today, 'customs_cents');
  const prevCents = sum(prevStart, prevEnd, 'shop_cents') + sum(prevStart, prevEnd, 'customs_cents');

  const daily = (n: number, caption: string, from: string): SalesRange => {
    const bars = Array.from({ length: n }, (_, i) => {
      const key = iso(t0 - (n - 1 - i) * DAY);
      const x = by.get(key);
      const [, mm, dd] = key.split('-').map(Number) as [number, number, number];
      return { label: `${dd} ${MONTH_SHORT[mm - 1]}`, cents: (x?.shop_cents ?? 0) + (x?.customs_cents ?? 0) };
    });
    const first = iso(t0 - (n - 1) * DAY);
    const shop = sum(first, input.today, 'shop_cents'), customs = sum(first, input.today, 'customs_cents');
    return { bars, total: shop + customs, shop, customs, caption, from };
  };

  const months = Array.from({ length: 12 }, (_, i) => {
    const k = (y * 12 + (m - 1)) - (11 - i);
    return { yy: Math.floor(k / 12), mm: (k % 12) + 1 };
  });
  const monthBars = months.map(({ yy, mm }) => {
    const p = `${yy}-${String(mm).padStart(2, '0')}-`;
    const rows = input.days.filter((x) => x.d.startsWith(p));
    return { label: MONTH_SHORT[mm - 1]!, cents: rows.reduce((a, x) => a + x.shop_cents + x.customs_cents, 0), shop: rows.reduce((a, x) => a + x.shop_cents, 0) };
  });
  const yearTotal = monthBars.reduce((a, b) => a + b.cents, 0), yearShop = monthBars.reduce((a, b) => a + b.shop, 0);

  return {
    today: { cents: todayCents, orders: todayOrders, avgCents: todayOrders ? Math.round(todayCents / todayOrders) : null },
    month: {
      label: cap(MONTH_NAMES[m - 1]!), cents, prevLabel: MONTH_NAMES[prevM - 1]!, prevShort: MONTH_SHORT[prevM - 1]!, prevCents, prevDays,
      deltaBp: prevCents > 0 ? Math.round(((cents - prevCents) * 10_000) / prevCents) : null,
    },
    ranges: {
      '7d': daily(7, 'últimos 7 días', 'hace 7 días'),
      '30d': daily(30, 'últimos 30 días', 'hace 30 días'),
      '12m': { bars: monthBars.map(({ label, cents: c }) => ({ label, cents: c })), total: yearTotal, shop: yearShop, customs: yearTotal - yearShop,
               caption: 'últimos 12 meses', from: monthBars[0]!.label },
    },
  };
}

/** «▲ 18 % frente al 1–15 nov», «▼ 5 % …», «= igual que …» o «Sin ventas el …». */
export function deltaText(m: MonthCompare): string {
  const what = m.prevDays === null ? `a ${m.prevLabel}` : `al 1–${m.prevDays} ${m.prevShort}`;
  if (m.deltaBp === null) return m.prevDays === null ? `Sin datos de ${m.prevLabel}` : `Sin ventas el 1–${m.prevDays} ${m.prevShort}`;
  const p = Math.round(Math.abs(m.deltaBp) / 100);
  if (p === 0) return `= igual que ${what === `a ${m.prevLabel}` ? m.prevLabel : `el 1–${m.prevDays} ${m.prevShort}`}`;
  return `${m.deltaBp > 0 ? '▲' : '▼'} ${p} % frente ${what}`;
}

export const parseRange = (raw: string | undefined): RangeKey => (raw === '7d' || raw === '12m' ? raw : '30d');
