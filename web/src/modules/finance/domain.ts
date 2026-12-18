/*
 * Finanzas (12): reglas puras en céntimos sobre los hechos que devuelve admin_finance
 * (pedidos cobrados con sus líneas y costes, customs cobrados con sus horas reales y
 * gastos). Periodo, cuenta, cobros por método, IVA del trimestre, margen por colección
 * y canal, margen medio del Inicio y CSV para la gestoría. Todo con IVA 21 % incluido
 * en los precios (margin.ts). Un solo sitio para las reglas: la base solo da hechos.
 */
import { ratioBp, type BasisPoints, type Cents } from '@/lib/money';
import { customCode } from '@/modules/crm/domain';
import { csvCell } from '@/modules/orders/domain';
import { MONTH_NAMES } from '@/modules/orders/sales';
import { allocate, baseCents, customMargin, lineCost, orderMargin, type SaleMargin } from './margin';

// ---------------------------------------------------------------------------
// Tipos (lo que devuelve admin_finance / admin_finance_export)
// ---------------------------------------------------------------------------
export type CostFacts = { materials_cents: number; minutes: number; packaging_cents: number };
export type SaleLine = { quantity: number; line_cents: number; drop: { slug: string; name: string } | null; cost: CostFacts | null };
export type OrderFacts = {
  id: string; number: number; paid_on: string; paid_cents: number; refunded_cents: number; shipping_cents: number;
  /** card (también Apple Pay y Google Pay), link o paypal; null = no consta (pedidos de antes de guardarlo). */
  method: string | null;
  lines: SaleLine[];
};
export type CustomFacts = { id: string; number: number; paid_on: string; quote_cents: number; material_cents: number; minutes: number };

export const CATEGORIES = [
  { key: 'estudio', label: 'Estudio' }, { key: 'web', label: 'Web' }, { key: 'software', label: 'Software' },
  { key: 'materiales', label: 'Materiales' }, { key: 'envios', label: 'Envíos' }, { key: 'otros', label: 'Otros' },
] as const;
export type ExpenseCategory = (typeof CATEGORIES)[number]['key'];
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label])) as Record<ExpenseCategory, string>;

export type Expense = {
  id: string; spent_on: string; concept: string; category: ExpenseCategory; total_cents: number; vat_cents: number;
  supplier: string | null; fixed: boolean;
};
export type FinanceFacts = { rate_cents: number; orders: OrderFacts[]; customs: CustomFacts[]; expenses: Expense[] };

/** Objetivo de margen del canvas («Objetivo: 55 %»). */
export const MARGIN_TARGET_BP: BasisPoints = 5500;

// ---------------------------------------------------------------------------
// Periodos (días de Madrid; rangos [from, to) con fechas AAAA-MM-DD)
// ---------------------------------------------------------------------------
export type PeriodKind = 'mes' | 'trimestre' | 'anio';
export const PERIOD_KINDS: readonly PeriodKind[] = ['mes', 'trimestre', 'anio'];
export type Range = { from: string; to: string };
export type Period = Range & {
  kind: PeriodKind; ref: string; label: string; pill: string; inProgress: boolean;
  prev: Range & { label: string };
  /** Con qué se compara: el periodo anterior entero o, si este está en curso, sus mismos días (como las ventas del Inicio). */
  compareTo: Range;
  /** Trimestre del IVA que hay que apartar: el de hoy si el periodo está en curso; si no, el de su último día. */
  quarter: Range & { label: string };
  prevRef: string | null; nextRef: string | null;
};

const pad = (n: number) => String(n).padStart(2, '0');
const ym = (k: number) => ({ y: Math.floor(k / 12), m: (k % 12) + 1 });
const day1 = (k: number) => { const { y, m } = ym(k); return `${y}-${pad(m)}-01`; };
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const ORD = ['1.er', '2.º', '3.er', '4.º'];
const MIN_K = 2020 * 12;
export const inRange = (d: string, r: Range) => d >= r.from && d < r.to;

/** ?periodo=mes|trimestre|anio&ref=AAAA-MM. Lo que no se entiende, o es futuro o anterior a 2020, vuelve al mes de hoy. */
export function parsePeriod(kind: string | undefined, ref: string | undefined, today: string): Period {
  const k0 = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  const okKind = (PERIOD_KINDS as readonly string[]).includes(kind ?? '') ? (kind as PeriodKind) : 'mes';
  const m = /^(\d{4})-(\d{2})$/.exec(ref ?? '');
  let k = m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? Number(m[1]) * 12 + Number(m[2]) - 1 : k0;
  if (k > k0 || k < MIN_K) k = k0;
  const start = okKind === 'mes' ? k : okKind === 'trimestre' ? k - (k % 3) : k - (k % 12);
  const len = okKind === 'mes' ? 1 : okKind === 'trimestre' ? 3 : 12;
  const { y, m: mo } = ym(start);
  const q = Math.floor((mo - 1) / 3);
  const label = okKind === 'mes' ? `${cap(MONTH_NAMES[mo - 1]!)} ${y}` : okKind === 'trimestre' ? `${ORD[q]} trimestre ${y}` : String(y);
  const pill = okKind === 'mes' ? cap(MONTH_NAMES[mo - 1]!) : okKind === 'trimestre' ? `${ORD[q]} trimestre` : String(y);
  const p = ym(start - len);
  const prevLabel = okKind === 'mes' ? MONTH_NAMES[p.m - 1]! : okKind === 'trimestre' ? `${ORD[Math.floor((p.m - 1) / 3)]} trimestre` : String(p.y);
  const inProgress = k0 >= start && k0 < start + len;
  const qk = inProgress ? k0 - (k0 % 3) : start + len - 3;
  const qy = ym(qk);
  const refOf = (x: number) => { const v = ym(x); return `${v.y}-${pad(v.m)}`; };
  // En curso: del anterior, solo los mismos días que van de este (hoy incluido), sin pasar de su final.
  const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const elapsed = Math.round((dayMs(today) - dayMs(day1(start))) / 86_400_000) + 1;
  const sameDaysTo = new Date(dayMs(day1(start - len)) + elapsed * 86_400_000).toISOString().slice(0, 10);
  const compareTo = inProgress && sameDaysTo < day1(start) ? { from: day1(start - len), to: sameDaysTo } : { from: day1(start - len), to: day1(start) };
  return {
    kind: okKind, ref: refOf(k), from: day1(start), to: day1(start + len), label, pill, inProgress,
    prev: { from: day1(start - len), to: day1(start), label: prevLabel }, compareTo,
    quarter: { from: day1(qk), to: day1(qk + 3), label: `${ORD[Math.floor((qy.m - 1) / 3)]} trimestre ${qy.y}` },
    prevRef: start - len >= MIN_K ? refOf(start - len) : null,
    nextRef: start + len <= k0 ? refOf(start + len) : null,
  };
}

/** Lo que hay que pedir a la base de una vez: el periodo, el anterior (comparativa) y el trimestre del IVA. */
export function factsRange(p: Period): Range {
  return { from: [p.prev.from, p.quarter.from].sort()[0]!, to: [p.to, p.quarter.to].sort()[1]! };
}

// ---------------------------------------------------------------------------
// Margen de cada venta
// ---------------------------------------------------------------------------
const unit = (c: CostFacts | null) => (c ? { materialsCents: c.materials_cents, minutes: c.minutes, packagingCents: c.packaging_cents } : null);
/** Un pedido raro (más reembolsado que cobrado, p. ej. sin importe cobrado) no tumba la pantalla: cuenta como reembolsado entero y se avisa. */
const isOdd = (o: OrderFacts) => o.refunded_cents > o.paid_cents;
const refundedOf = (o: OrderFacts) => Math.min(o.refunded_cents, o.paid_cents);
export const marginOfOrder = (o: OrderFacts, rateCents: number): SaleMargin =>
  orderMargin({ paidCents: o.paid_cents, refundedCents: refundedOf(o), shippingChargedCents: o.shipping_cents, lines: o.lines.map((l) => ({ quantity: l.quantity, cost: unit(l.cost) })) }, { rateCents });
export const marginOfCustom = (c: CustomFacts, rateCents: number): SaleMargin =>
  customMargin({ quoteCents: c.quote_cents, materialsCents: c.material_cents, minutes: c.minutes }, { rateCents });

const netOf = (o: OrderFacts) => o.paid_cents - refundedOf(o);
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const bpOf = (part: number, whole: number) => (whole > 0 ? ratioBp(part, whole) : null);

// ---------------------------------------------------------------------------
// Cuenta del periodo (sin IVA), cobros, IVA del trimestre y margen por origen
// ---------------------------------------------------------------------------
export type AccountKey = 'shop' | 'customs' | 'materials' | 'labour' | 'fees' | 'shipping' | 'fixed' | 'other';
export type AccountRow = { key: AccountKey; cents: Cents; bp: BasisPoints | null; cost: boolean };
export type SourceRow = { key: string; name: string; collection: boolean; revenueCents: Cents; costCents: Cents; profitCents: Cents; marginBp: BasisPoints | null };
export type MethodKey = 'card' | 'paypal' | 'link' | 'unknown';
export type MethodRow = { key: MethodKey; label: string; cents: Cents; bp: BasisPoints | null };
export type TaxEstimate = { label: string; outputVatCents: Cents; inputVatCents: Cents; cents: Cents };

export type FinanceView = {
  kpis: { revenueCents: Cents; costsCents: Cents; profitCents: Cents; marginBp: BasisPoints | null; deltaBp: number | null; prevLabel: string };
  account: AccountRow[];
  result: { cents: Cents; bp: BasisPoints | null };
  labour: { minutes: number; rateCents: Cents };
  methods: MethodRow[];
  /** null en demo: el canvas deja «[IMPORTE] €». */
  tax: TaxEstimate | null;
  collections: SourceRow[];
  channels: SourceRow[];
  /** shippingChargedCents: envíos que paga el cliente (sin IVA), dentro de «Ventas de la tienda» pero fuera de los márgenes. */
  /** oddOrders: pedidos con más reembolsado que cobrado (se cuentan como reembolsados enteros). */
  notes: { uncostedOrders: number; materialPurchasesCents: Cents; shippingChargedCents: Cents; oddOrders: number; estimatedFees: boolean };
  hasData: boolean;
};

type Slice = { orders: OrderFacts[]; customs: CustomFacts[]; expenses: Expense[] };
const slice = (f: FinanceFacts, r: Range): Slice => ({
  orders: f.orders.filter((o) => inRange(o.paid_on, r)), customs: f.customs.filter((c) => inRange(c.paid_on, r)),
  expenses: f.expenses.filter((e) => inRange(e.spent_on, r)),
});
const expBase = (e: Expense) => e.total_cents - e.vat_cents;

function account(s: Slice, rate: number) {
  const om = s.orders.map((o) => marginOfOrder(o, rate));
  const cm = s.customs.map((c) => marginOfCustom(c, rate));
  const all = [...om, ...cm];
  // En la cuenta, las ventas de la tienda llevan el envío cobrado: aquí sí restan los gastos «Envíos» reales.
  const shippingCharged = sum(om, (m) => m.shippingChargedCents);
  const shop = sum(om, (m) => m.revenueCents) + shippingCharged, customs = sum(cm, (m) => m.revenueCents);
  const revenue = shop + customs;
  const shippingExp = sum(s.expenses.filter((e) => e.category === 'envios'), expBase);
  const rest = s.expenses.filter((e) => e.category !== 'envios' && e.category !== 'materiales');
  const cents: Record<AccountKey, number> = {
    shop, customs,
    materials: sum(all, (m) => m.materialsCents), labour: sum(all, (m) => m.labourCents), fees: sum(all, (m) => m.feeCents),
    shipping: sum(om, (m) => m.packagingCents) + shippingExp,
    fixed: sum(rest.filter((e) => e.fixed), expBase), other: sum(rest.filter((e) => !e.fixed), expBase),
  };
  const costs = cents.materials + cents.labour + cents.fees + cents.shipping + cents.fixed + cents.other;
  return {
    cents, revenue, costs, minutes: sum(all, (m) => m.labourMinutes),
    uncosted: om.filter((m) => !m.costKnown).length, shippingCharged, odd: s.orders.filter(isOdd).length,
    purchases: sum(s.expenses.filter((e) => e.category === 'materiales'), expBase),
  };
}

const ACCOUNT_ORDER: AccountKey[] = ['shop', 'customs', 'materials', 'labour', 'fees', 'shipping', 'fixed', 'other'];

/** Margen por colección (= drop) y por canal (tienda / customs). Sin el envío que paga el cliente (es un paso) ni gastos del mes. */
export function sources(s: Slice, rate: number): { collections: SourceRow[]; channels: SourceRow[] } {
  const by = new Map<string, { name: string; revenue: number; cost: number }>();
  let shopRev = 0, shopCost = 0;
  for (const o of s.orders) {
    const m = marginOfOrder(o, rate);
    shopRev += m.revenueCents; shopCost += m.revenueCents - m.profitCents;
    const weights = o.lines.map((l) => l.line_cents);
    const rev = allocate(m.revenueCents, weights), fee = allocate(m.feeCents, weights);
    const refundedAll = o.paid_cents > 0 && netOf(o) === 0;
    o.lines.forEach((l, i) => {
      const key = l.drop?.slug ?? '_';
      const c = refundedAll ? { materials: 0, labour: 0, packaging: 0 } : lineCost({ quantity: l.quantity, cost: unit(l.cost) }, rate);
      const row = by.get(key) ?? { name: l.drop?.name ?? 'Sin colección', revenue: 0, cost: 0 };
      row.revenue += rev[i]!; row.cost += c.materials + c.labour + c.packaging + fee[i]!;
      by.set(key, row);
    });
  }
  const row = (key: string, name: string, collection: boolean, revenue: number, cost: number): SourceRow =>
    ({ key, name, collection, revenueCents: revenue, costCents: cost, profitCents: revenue - cost, marginBp: bpOf(revenue - cost, revenue) });
  const collections = [...by.entries()].map(([k, v]) => row(k, v.name, k !== '_', v.revenue, v.cost))
    .sort((a, b) => b.revenueCents - a.revenueCents || a.name.localeCompare(b.name));
  const cm = s.customs.map((c) => marginOfCustom(c, rate));
  const cRev = sum(cm, (m) => m.revenueCents), cProfit = sum(cm, (m) => m.profitCents);
  const channels = [row('tienda', 'Tienda', false, shopRev, shopCost), row('customs', 'Customs', false, cRev, cRev - cProfit)];
  return { collections, channels };
}

const METHOD_LABEL: Record<MethodKey, string> = { card: 'Tarjeta', paypal: 'PayPal', link: 'Link', unknown: 'Sin dato' };

/** Cobros del periodo con IVA por método. Sin Bizum (no se ofrece). Sin método guardado y customs → «Sin dato». */
export function methodRows(f: FinanceFacts, r: Range): MethodRow[] {
  const s = slice(f, r);
  const c: Record<MethodKey, number> = { card: 0, paypal: 0, link: 0, unknown: 0 };
  for (const o of s.orders) {
    const k = o.method === 'card' || o.method === 'paypal' || o.method === 'link' ? o.method : 'unknown';
    c[k] += netOf(o);
  }
  c.unknown += sum(s.customs, (x) => x.quote_cents);
  const total = c.card + c.paypal + c.link + c.unknown;
  return (['card', 'paypal', 'link', 'unknown'] as MethodKey[]).filter((k) => k !== 'unknown' || c.unknown > 0)
    .map((k) => ({ key: k, label: METHOD_LABEL[k], cents: c[k], bp: bpOf(c[k], total) }));
}

/** IVA del trimestre: repercutido (ventas netas de reembolsos y customs) − soportado (gastos). Estimación. */
export function taxEstimate(f: FinanceFacts, p: Pick<Period, 'quarter'>): TaxEstimate {
  const s = slice(f, p.quarter);
  const vat = (c: number) => c - baseCents(c);
  const out = sum(s.orders, (o) => vat(netOf(o))) + sum(s.customs, (c) => vat(c.quote_cents));
  const inp = sum(s.expenses, (e) => e.vat_cents);
  return { label: p.quarter.label, outputVatCents: out, inputVatCents: inp, cents: out - inp };
}

export function buildFinance(f: FinanceFacts, p: Period): FinanceView {
  const s = slice(f, p);
  const a = account(s, f.rate_cents);
  const prev = account(slice(f, p.compareTo), f.rate_cents);
  const profit = a.revenue - a.costs;
  return {
    kpis: {
      revenueCents: a.revenue, costsCents: a.costs, profitCents: profit, marginBp: bpOf(profit, a.revenue),
      deltaBp: prev.revenue > 0 ? Math.round(((a.revenue - prev.revenue) * 10_000) / prev.revenue) : null, prevLabel: p.prev.label,
    },
    account: ACCOUNT_ORDER.map((key) => ({ key, cents: a.cents[key], bp: bpOf(a.cents[key], a.revenue), cost: key !== 'shop' && key !== 'customs' })),
    result: { cents: profit, bp: bpOf(profit, a.revenue) },
    labour: { minutes: a.minutes, rateCents: f.rate_cents },
    methods: methodRows(f, p),
    tax: taxEstimate(f, p),
    ...sources(s, f.rate_cents),
    notes: { uncostedOrders: a.uncosted, materialPurchasesCents: a.purchases, shippingChargedCents: a.shippingCharged, oddOrders: a.odd, estimatedFees: true },
    hasData: s.orders.length + s.customs.length + s.expenses.length > 0,
  };
}

/** «Margen medio» del Inicio: beneficio / ingresos de lo vendido con coste completo (tras materiales, taller y comisiones; sin el envío cobrado). */
export function marginSummary(f: FinanceFacts, r: Range): { marginBp: BasisPoints; sales: number; uncosted: number } | null {
  const s = slice(f, r);
  const om = s.orders.map((o) => marginOfOrder(o, f.rate_cents));
  const ok = [...om.filter((m) => m.costKnown && m.revenueCents > 0), ...s.customs.map((c) => marginOfCustom(c, f.rate_cents)).filter((m) => m.revenueCents > 0)];
  const revenue = sum(ok, (m) => m.revenueCents);
  if (revenue <= 0) return null;
  return { marginBp: ratioBp(sum(ok, (m) => m.profitCents), revenue), sales: ok.length, uncosted: om.filter((m) => !m.costKnown).length };
}

/** «▲ 18 % frente a noviembre», «▼ 5 % frente al 3.er trimestre», «= igual que 2025» o «Sin ingresos en noviembre». */
export function deltaLabel(deltaBp: number | null, prevLabel: string): string {
  if (deltaBp == null) return `Sin ingresos en ${prevLabel}`;
  const p = Math.round(Math.abs(deltaBp) / 100);
  if (p === 0) return `= igual que ${prevLabel}`;
  return `${deltaBp > 0 ? '▲' : '▼'} ${p} % frente ${prevLabel.includes('trimestre') ? 'al' : 'a'} ${prevLabel}`;
}

// ---------------------------------------------------------------------------
// Exportar para la gestoría (CSV: punto y coma, UTF-8 con BOM, a prueba de fórmulas)
// ---------------------------------------------------------------------------
const money = (c: number) => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)},${pad(Math.abs(c) % 100)}`;
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const FINANCE_CSV_HEAD = ['Tipo', 'Fecha', 'Referencia', 'Concepto', 'Categoría', 'Proveedor', 'Fijo mensual', 'Base (€)', 'IVA (€)', 'Total (€)', 'Reembolsado (€)'];

/** Ingresos (pedidos netos de reembolsos y customs cobrados) y gastos del periodo, con base, IVA y total. Sin datos personales. */
export function financeCsv(f: FinanceFacts, r: Range): string {
  const s = slice(f, r);
  type Row = { d: string; kind: 0 | 1; cells: unknown[]; base: number; vat: number; total: number };
  const rows: Row[] = [];
  for (const o of s.orders) {
    const net = netOf(o), base = baseCents(net);
    rows.push({ d: o.paid_on, kind: 0, base, vat: net - base, total: net, cells: ['Ingreso', dmy(o.paid_on), `Pedido #${o.number}`,
      net === 0 && o.paid_cents > 0 ? 'Venta de la tienda (reembolsada)' : 'Venta de la tienda', 'Tienda', '', '', money(base), money(net - base), money(net), money(o.refunded_cents)] });
  }
  for (const c of s.customs) {
    const base = baseCents(c.quote_cents);
    rows.push({ d: c.paid_on, kind: 0, base, vat: c.quote_cents - base, total: c.quote_cents, cells: ['Ingreso', dmy(c.paid_on), `Custom ${customCode(c.number)}`,
      'Custom cobrado', 'Customs', '', '', money(base), money(c.quote_cents - base), money(c.quote_cents), money(0)] });
  }
  for (const e of s.expenses) {
    rows.push({ d: e.spent_on, kind: 1, base: expBase(e), vat: e.vat_cents, total: e.total_cents, cells: ['Gasto', dmy(e.spent_on), '', e.concept,
      CATEGORY_LABEL[e.category] ?? e.category, e.supplier ?? '', e.fixed ? 'Sí' : 'No', money(expBase(e)), money(e.vat_cents), money(e.total_cents), ''] });
  }
  rows.sort((a, b) => (a.d === b.d ? a.kind - b.kind : a.d < b.d ? -1 : 1));
  const tot = (k: 0 | 1, label: string) => {
    const xs = rows.filter((x) => x.kind === k);
    return [label, '', '', '', '', '', '', money(sum(xs, (x) => x.base)), money(sum(xs, (x) => x.vat)), money(sum(xs, (x) => x.total)), ''];
  };
  const lines = [FINANCE_CSV_HEAD, ...rows.map((x) => x.cells), tot(0, 'Total ingresos'), tot(1, 'Total gastos')];
  return '\uFEFF' + lines.map((l) => l.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
