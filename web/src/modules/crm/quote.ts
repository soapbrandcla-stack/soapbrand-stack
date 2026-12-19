/*
 * Presupuesto de un custom (hoja A4 que se guarda como PDF desde el navegador).
 * Reglas puras: importes en céntimos (IVA 21 % incluido), cliente anonimizado y
 * datos de empresa de Ajustes sin NIF salvo que el dueño lo active.
 */
import { grossToNet, ratioBp, type BasisPoints, type Cents } from '@/lib/money';
import { VAT_BP } from '@/modules/finance/margin';
import type { Company } from '@/modules/settings/domain';
import type { CustomSummary } from './domain';

export const PENDIENTE = '[PENDIENTE]';

export type QuoteAmounts = {
  totalCents: Cents; baseCents: Cents; vatCents: Cents; vatBp: BasisPoints;
  depositCents: Cents; depositBp: BasisPoints; pendingCents: Cents;
};

/**
 * Total IVA incluido, su base e IVA, la señal (la pactada o, si no hay, la mitad, como depositPlan)
 * y lo que queda a la entrega. Sin precio (o a cero) no hay presupuesto: null.
 */
export function quoteAmounts(c: Pick<CustomSummary, 'quote_cents' | 'deposit_cents' | 'deposit_paid_at' | 'paid_at'>): QuoteAmounts | null {
  const total = c.quote_cents;
  if (total == null || !Number.isSafeInteger(total) || total <= 0) return null;
  const base = grossToNet(total, VAT_BP);
  const deposit = c.deposit_cents ?? Math.round(total / 2);
  return {
    totalCents: total, baseCents: base, vatCents: total - base, vatBp: VAT_BP,
    depositCents: deposit, depositBp: ratioBp(deposit, total), pendingCents: Math.max(0, total - deposit),
  };
}

/** Cliente del presupuesto: nombre y contacto; con la ficha borrada (RGPD), nada personal. */
export function quoteClient(c: Pick<CustomSummary['customer'], 'name' | 'email' | 'anonymized'>): { name: string; contact: string } {
  if (c.anonymized) return { name: 'Cliente borrado', contact: 'Datos anonimizados (derecho de supresión)' };
  return { name: c.name || c.email, contact: c.email };
}

/** Datos de empresa (Ajustes). El NIF solo si el dueño lo ha activado; lo que falta, [PENDIENTE]. */
export function companyLines(c: Company, opts: { showTaxId?: boolean } = {}): { name: string; address: string; email: string; taxId: string } {
  const or = (v: string) => v.trim() || PENDIENTE;
  return { name: or(c.legalName), address: or(c.address), email: or(c.email), taxId: opts.showTaxId ? or(c.taxId) : PENDIENTE };
}

/** Validez del presupuesto: no hay dato en Ajustes todavía. */
export function quoteValidity(days: number | null): string {
  return days == null ? 'TODO-MATERIAL: validez del presupuesto (días) por definir' : `${days} días desde la fecha del presupuesto`;
}

/** Condiciones: dinero y legal, claras y sin bromas. */
export const QUOTE_TERMS: readonly string[] = [
  'Precios en euros con IVA incluido (21 %).',
  'La señal se paga al aceptar el presupuesto y se descuenta del total. El pendiente se paga a la entrega.',
  'Los customs no admiten desistimiento: son piezas hechas a medida para ti.',
  'Forma de pago: con tarjeta, Link o PayPal, por el enlace de pago que te enviamos.',
];
