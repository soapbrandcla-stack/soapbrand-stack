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
