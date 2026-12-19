/*
 * Presupuesto del custom (PDF por impresión): importes en céntimos, cliente
 * anonimizado y datos de empresa sin NIF salvo que el dueño lo active.
 */
import { describe, expect, it } from 'vitest';
import { companyLines, PENDIENTE, quoteAmounts, quoteClient, QUOTE_TERMS, quoteValidity } from '@/modules/crm/quote';
import { EMPTY_COMPANY } from '@/modules/settings/domain';

const base = { deposit_cents: null, deposit_paid_at: null, paid_at: null };

describe('importes del presupuesto', () => {
  it('total IVA incluido (21 %) desglosado en base e IVA, señal del 50 % y pendiente a la entrega', () => {
    const a = quoteAmounts({ ...base, quote_cents: 145_000 })!;
    expect(a).toEqual({ totalCents: 145_000, baseCents: 119_835, vatCents: 25_165, vatBp: 2100, depositCents: 72_500, depositBp: 5000, pendingCents: 72_500 });
    expect(a.baseCents + a.vatCents).toBe(a.totalCents);
  });

  it('la señal pactada manda (importe y porcentaje) y el pendiente es el resto', () => {
    const a = quoteAmounts({ ...base, quote_cents: 65_000, deposit_cents: 20_000 })!;
    expect(a.depositCents).toBe(20_000);
    expect(a.depositBp).toBe(3077);
    expect(a.pendingCents).toBe(45_000);
  });

  it('todo en céntimos enteros, también con importes impares', () => {
    const a = quoteAmounts({ ...base, quote_cents: 999 })!;
    expect([a.baseCents, a.vatCents, a.depositCents, a.pendingCents].every(Number.isSafeInteger)).toBe(true);
    expect(a.baseCents + a.vatCents).toBe(999);
    expect(a.depositCents + a.pendingCents).toBe(999);
  });

  it('una señal mayor que el total no deja un pendiente negativo', () => {
    expect(quoteAmounts({ ...base, quote_cents: 10_000, deposit_cents: 12_000 })!.pendingCents).toBe(0);
  });

  it('sin precio (o a cero) no hay presupuesto', () => {
    expect(quoteAmounts({ ...base, quote_cents: null })).toBeNull();
    expect(quoteAmounts({ ...base, quote_cents: 0 })).toBeNull();
  });
});

describe('cliente y empresa', () => {
  it('cliente con nombre y correo; suprimido (RGPD): datos anonimizados', () => {
    expect(quoteClient({ name: 'Marta R.', email: 'marta.r@correo.es' })).toEqual({ name: 'Marta R.', contact: 'marta.r@correo.es' });
    expect(quoteClient({ name: '', email: 'x@correo.es' })).toEqual({ name: 'x@correo.es', contact: 'x@correo.es' });
    const gone = quoteClient({ name: 'Cliente borrado', email: 'borrado-abc@anonimo.invalid', anonymized: true });
    expect(gone).toEqual({ name: 'Cliente borrado', contact: 'Datos anonimizados (derecho de supresión)' });
    expect(JSON.stringify(gone)).not.toContain('anonimo.invalid');
  });

  it('datos de empresa de Ajustes, sin NIF: lo que falta sale como [PENDIENTE]', () => {
    expect(companyLines(EMPTY_COMPANY)).toEqual({ name: PENDIENTE, address: PENDIENTE, email: PENDIENTE, taxId: PENDIENTE });
    const lines = companyLines({ legalName: 'Taller S.L.', taxId: 'B12345678', address: 'Calle 1, Valencia', email: 'hola@ejemplo.es' });
    expect(lines).toEqual({ name: 'Taller S.L.', address: 'Calle 1, Valencia', email: 'hola@ejemplo.es', taxId: PENDIENTE });
  });

  it('el NIF solo sale si el dueño lo ha activado', () => {
    const c = { legalName: 'Taller S.L.', taxId: 'B12345678', address: '', email: '' };
    expect(companyLines(c, { showTaxId: true }).taxId).toBe('B12345678');
    expect(companyLines({ ...c, taxId: '' }, { showTaxId: true }).taxId).toBe(PENDIENTE);
  });
});

describe('condiciones', () => {
  it('claras y sin bromas: sin desistimiento, IVA incluido, señal y pendiente, y pago con tarjeta, Link o PayPal (sin Bizum)', () => {
    const all = QUOTE_TERMS.join(' ');
    expect(all).toContain('Los customs no admiten desistimiento');
    expect(all).toContain('IVA incluido');
    expect(all).toMatch(/tarjeta, Link o PayPal/);
    expect(all).not.toMatch(/bizum/i);
  });

  it('validez: sin dato, TODO-MATERIAL', () => {
    expect(quoteValidity(null)).toMatch(/^TODO-MATERIAL/);
    expect(quoteValidity(30)).toBe('30 días desde la fecha del presupuesto');
  });
});
