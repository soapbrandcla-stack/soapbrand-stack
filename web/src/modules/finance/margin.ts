/*
 * Coste y margen por unidad (lo usan Market y Finanzas). Puro y en céntimos enteros.
 *   · IVA 21 % siempre incluido en el precio: base = precio / 1,21 (redondeado).
 *   · Comisión de pago ≈ 1,5 % del precio con IVA + 0,25 €: ESTIMACIÓN con la tarifa de Stripe para tarjetas
 *     del EEE. PayPal (≈ 2,9–3,5 % + 0,35 €) y las tarjetas de fuera del EEE cuestan más, así que con ellas el margen
 *     real es algo menor. Finanzas debe usar la comisión real de cada cobro (balance_transaction.fee) cuando la tenga.
 *   · Beneficio = base − materiales − horas × tarifa de taller − comisión − packaging.
 *   · Margen % sobre la base (lo que de verdad es nuestro).
 * Las divisiones redondean al par más cercano con aritmética entera (divideHalfEven).
 */
import { BASIS_POINTS, divideHalfEven, ratioBp, type BasisPoints, type Cents } from '@/lib/money';

/** IVA general, siempre incluido en los precios de la tienda. */
export const VAT_BP: BasisPoints = 2100;
/** Comisión de pago estimada (tarjeta del EEE en Stripe): parte proporcional (sobre el precio con IVA) y parte fija. */
export const PAYMENT_FEE_BP: BasisPoints = 150;
export const PAYMENT_FEE_FIXED_CENTS: Cents = 25;
/** Tarifa de taller por defecto (settings.workshop_rate_cents; hoy 12 €/h). */
export const WORKSHOP_RATE_CENTS: Cents = 1200;

export type Rates = { rateCents: Cents; feeBp: BasisPoints; feeFixedCents: Cents; vatBp: BasisPoints };
export const DEFAULT_RATES: Rates = { rateCents: WORKSHOP_RATE_CENTS, feeBp: PAYMENT_FEE_BP, feeFixedCents: PAYMENT_FEE_FIXED_CENTS, vatBp: VAT_BP };

/** Coste de una unidad: materiales y packaging en céntimos, horas de taller previstas en minutos. */
export type UnitCost = { materialsCents: Cents; minutes: number; packagingCents: Cents };

export type Margin = {
  priceCents: Cents; baseCents: Cents; vatCents: Cents; materialsCents: Cents; labourCents: Cents; feeCents: Cents; packagingCents: Cents;
  profitCents: Cents;
  /** Margen sobre la base en puntos básicos (null sin precio). */
  marginBp: BasisPoints | null;
};

function whole(n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} debe ser un entero no negativo`);
  return n;
}

/** Precio con IVA → base imponible. */
export function baseCents(priceCents: Cents, vatBp: BasisPoints = VAT_BP): Cents {
  return divideHalfEven(whole(priceCents, 'precio') * BASIS_POINTS, BASIS_POINTS + whole(vatBp, 'IVA'));
}

export const vatCents = (priceCents: Cents, vatBp: BasisPoints = VAT_BP): Cents => priceCents - baseCents(priceCents, vatBp);

export function paymentFeeCents(priceCents: Cents, o: Partial<Pick<Rates, 'feeBp' | 'feeFixedCents'>> = {}): Cents {
  const bp = whole(o.feeBp ?? PAYMENT_FEE_BP, 'comisión'), fixed = whole(o.feeFixedCents ?? PAYMENT_FEE_FIXED_CENTS, 'comisión fija');
  return divideHalfEven(whole(priceCents, 'precio') * bp, BASIS_POINTS) + fixed;
}

export function labourCents(minutes: number, rateCents: Cents = WORKSHOP_RATE_CENTS): Cents {
  return divideHalfEven(whole(minutes, 'minutos') * whole(rateCents, 'tarifa'), 60);
}

/** Lo ya gastado en una unidad hecha (materiales + horas). Sin packaging: se gasta al enviar. */
export function productionCents(cost: UnitCost, rateCents: Cents = WORKSHOP_RATE_CENTS): Cents {
  return whole(cost.materialsCents, 'materiales') + labourCents(cost.minutes, rateCents);
}

export function margin(priceCents: Cents, cost: UnitCost, rates: Partial<Rates> = {}): Margin {
  const r = { ...DEFAULT_RATES, ...rates };
  const base = baseCents(priceCents, r.vatBp);
  const materials = whole(cost.materialsCents, 'materiales');
  const packaging = whole(cost.packagingCents, 'packaging');
  const labour = labourCents(cost.minutes, r.rateCents);
  const fee = paymentFeeCents(priceCents, r);
  const profit = base - materials - labour - fee - packaging;
  return {
    priceCents, baseCents: base, vatCents: priceCents - base, materialsCents: materials, labourCents: labour, feeCents: fee,
    packagingCents: packaging, profitCents: profit, marginBp: base > 0 ? ratioBp(profit, base) : null,
  };
}

// ---------------------------------------------------------------------------
// Finanzas (12): margen REAL de lo vendido (un pedido de la tienda o un custom cobrado).
// ---------------------------------------------------------------------------
/**
 * Margen de una venta. Ingresos = base sin IVA de lo cobrado neto de reembolsos, SIN el envío que paga el cliente.
 * shippingChargedCents: base sin IVA del envío cobrado. Mientras no se guarde el coste real de cada envío se trata como
 *   un paso (entra y sale a Correos): no es ingreso del margen, ni tampoco coste. La cuenta del periodo sí lo suma a
 *   las ventas, porque allí restan los gastos «Envíos» reales.
 * shippingCents: coste real del envío si se conoce; null = «Sin dato» (no resta: no se inventa).
 * costKnown: false si alguna pieza no tiene coste en el Market (esa línea no resta nada).
 */
export type SaleMargin = {
  revenueCents: Cents; shippingChargedCents: Cents; vatCents: Cents; materialsCents: Cents; labourMinutes: number; labourCents: Cents; feeCents: Cents;
  packagingCents: Cents; shippingCents: Cents | null; profitCents: Cents; marginBp: BasisPoints | null; costKnown: boolean;
};

export type SaleLineCost = { quantity: number; cost: UnitCost | null };

function sale(revenue: Cents, shippingCharged: Cents, vat: Cents, materials: Cents, minutes: number, labour: Cents, fee: Cents, packaging: Cents,
  shipping: Cents | null, costKnown: boolean): SaleMargin {
  const profit = revenue - materials - labour - fee - packaging - (shipping ?? 0);
  return {
    revenueCents: revenue, shippingChargedCents: shippingCharged, vatCents: vat, materialsCents: materials, labourMinutes: minutes, labourCents: labour, feeCents: fee,
    packagingCents: packaging, shippingCents: shipping, profitCents: profit, marginBp: revenue > 0 ? ratioBp(profit, revenue) : null, costKnown,
  };
}

/** Coste de producción de una línea (cantidad × coste por unidad), con las horas de taller ya en céntimos. */
export function lineCost(l: SaleLineCost, rateCents: Cents = WORKSHOP_RATE_CENTS): { materials: Cents; minutes: number; labour: Cents; packaging: Cents } {
  if (!l.cost) return { materials: 0, minutes: 0, labour: 0, packaging: 0 };
  const q = whole(l.quantity, 'cantidad');
  const minutes = q * whole(l.cost.minutes, 'minutos');
  return { materials: q * whole(l.cost.materialsCents, 'materiales'), minutes, labour: labourCents(minutes, rateCents), packaging: q * whole(l.cost.packagingCents, 'packaging') };
}

/**
 * Pedido de la tienda: base de (cobrado − envío cobrado − reembolsado) − materiales − horas previstas × tarifa − comisión
 * − packaging − envío.
 *   · El envío que paga el cliente (shippingChargedCents, con IVA) no es ingreso del margen (ver SaleMargin). Un
 *     reembolso parcial se descuenta primero de las piezas (lo prudente: el envío ya se pagó); solo lo que pase de
 *     las piezas toca el envío.
 *   · La comisión es la ESTIMADA (paymentFeeCents) sobre todo lo cobrado (envío incluido): Stripe no la devuelve al reembolsar.
 *   · Reembolso total: sin ingresos ni coste de producción (la pieza vuelve o no se llegó a hacer); la comisión se pierde.
 */
export function orderMargin(o: { paidCents: Cents; refundedCents: Cents; shippingChargedCents?: Cents; lines: SaleLineCost[] }, rates: Partial<Rates> = {}, shippingCents: Cents | null = null): SaleMargin {
  const r = { ...DEFAULT_RATES, ...rates };
  const paid = whole(o.paidCents, 'cobrado'), refunded = whole(o.refundedCents, 'reembolsado');
  if (refunded > paid) throw new RangeError('el reembolso no puede pasar de lo cobrado');
  const net = paid - refunded;
  const refundedAll = paid > 0 && net === 0;
  const productNet = Math.max(0, net - whole(o.shippingChargedCents ?? 0, 'envío cobrado'));
  const gross = baseCents(net, r.vatBp);
  const base = baseCents(productNet, r.vatBp);
  let materials = 0, minutes = 0, labour = 0, packaging = 0;
  if (!refundedAll) for (const l of o.lines) {
    const c = lineCost(l, r.rateCents);
    materials += c.materials; minutes += c.minutes; labour += c.labour; packaging += c.packaging;
  }
  const fee = paid > 0 ? paymentFeeCents(paid, r) : 0;
  const known = refundedAll || (o.lines.length > 0 && o.lines.every((l) => l.cost != null));
  return sale(base, gross - base, net - gross, materials, minutes, labour, fee, packaging, shippingCents == null ? null : whole(shippingCents, 'envío'), known);
}

/** Custom cobrado: base del precio − materiales de sus piezas − horas REALES fichadas × tarifa − comisión estimada − envío. */
export function customMargin(c: { quoteCents: Cents; materialsCents: Cents; minutes: number }, rates: Partial<Rates> = {}, shippingCents: Cents | null = null): SaleMargin {
  const r = { ...DEFAULT_RATES, ...rates };
  const quote = whole(c.quoteCents, 'precio');
  const base = baseCents(quote, r.vatBp);
  const minutes = whole(c.minutes, 'minutos');
  return sale(base, 0, quote - base, whole(c.materialsCents, 'materiales'), minutes, labourCents(minutes, r.rateCents),
    quote > 0 ? paymentFeeCents(quote, r) : 0, 0, shippingCents == null ? null : whole(shippingCents, 'envío'), true);
}

/** Reparte un total en enteros proporcionales a los pesos (resto mayor; sin pesos, a partes iguales). Siempre suma el total. */
export function allocate(total: Cents, weights: number[]): Cents[] {
  if (!weights.length) return [];
  const w = weights.some((x) => x > 0) ? weights.map((x) => BigInt(Math.max(0, Math.round(x)))) : weights.map(() => 1n);
  const sum = w.reduce((a, b) => a + b, 0n);
  const t = BigInt(total);
  const parts = w.map((x) => (t * x) / sum);
  const rest = w.map((x, i) => ({ i, r: (t * x) % sum }));
  let left = Number(t - parts.reduce((a, b) => a + b, 0n));
  rest.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (let k = 0; left > 0; k++, left--) parts[rest[k % rest.length]!.i]! += 1n;
  return parts.map(Number);
}
