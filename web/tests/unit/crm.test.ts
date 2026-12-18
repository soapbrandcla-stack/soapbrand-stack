import { describe, expect, it } from 'vitest';
import { demoCustom, demoCustomers, demoCustoms } from '@/modules/crm/demo';
import {
  attention, avgOrderCents, canMove, customCode, customerStats, depositPlan, filterCustomers, initials, madrid, nextStage, pipelineStats,
  profitability, segmentsOf, shortDate, type CustomerFacts, type CustomSummary,
} from '@/modules/crm/domain';
import { euroInput, parseTags, readCustomData, readCustomer, readItems, readQuoteLines } from '@/modules/crm/forms';
import { errorCode } from '@/modules/crm/errors';
import { marginOfCustom } from '@/modules/finance/domain';

const NOW = new Date('2026-12-15T12:00:00Z');
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const person = (o: Partial<CustomerFacts>): CustomerFacts => ({
  id: 'x', email: 'x@correo.es', name: 'X', phone: null, city: null, kind: 'particular', tags: [], marketing_consent: false,
  consent_at: null, source: null, created_at: '2026-12-01T00:00:00Z', anonymized: false, orders_count: 0, spent_cents: 0,
  last_order_at: null, customs_count: 0, customs_open: 0, waitlist_count: 0, last_contact_at: '2026-12-01T00:00:00Z', ...o,
});

describe('segmentos de clientes', () => {
  it('repite, VIP por gasto o por etiqueta, customs, solo lista de espera y dormidos', () => {
    expect(segmentsOf(person({ orders_count: 2, spent_cents: 14300, last_order_at: '2026-12-14T00:00:00Z' }), NOW)).toEqual(['rep']);
    expect(segmentsOf(person({ spent_cents: 30000 }), NOW)).toEqual(['vip']);
    expect(segmentsOf(person({ tags: ['vip'] }), NOW)).toEqual(['vip']);
    expect(segmentsOf(person({ customs_count: 1 }), NOW)).toEqual(['cus']);
    expect(segmentsOf(person({ waitlist_count: 1 }), NOW)).toEqual(['wait']);
    expect(segmentsOf(person({ waitlist_count: 1, orders_count: 1, last_order_at: '2026-12-01T00:00:00Z' }), NOW)).toEqual([]);
    expect(segmentsOf(person({ orders_count: 1, last_order_at: '2026-05-01T00:00:00Z' }), NOW)).toEqual(['sleep']);
  });

  it('los datos de ejemplo cuadran con el diseño (8+ clientes, cada segmento con alguien)', () => {
    const all = demoCustomers(NOW);
    for (const s of ['rep', 'vip', 'cus', 'wait', 'sleep']) expect(filterCustomers(all, s, '', NOW).length).toBeGreaterThan(0);
    expect(filterCustomers(all, 'all', 'LUCIA', NOW).map((c) => c.name)).toEqual(['Lucía M.']);
    expect(filterCustomers(all, 'all', 'boda', NOW).map((c) => c.name)).toEqual(['Marta R.']);
  });

  it('las fichas borradas no salen en el listado ni en los contadores', () => {
    const list = [person({ id: 'a', name: 'Ana' }), person({ id: 'b', name: 'Cliente borrado', email: 'borrado-x@anonimo.invalid', anonymized: true, orders_count: 1 })];
    expect(filterCustomers(list, 'all', '', NOW).map((c) => c.id)).toEqual(['a']);
    expect(filterCustomers(list, 'all', 'borrado', NOW)).toEqual([]);
  });

  it('ticket medio en la tienda: solo pedidos cobrados', () => {
    expect(avgOrderCents([{ status: 'paid', total_cents: 1000 }, { status: 'delivered', total_cents: 3000 }, { status: 'refunded', total_cents: 9000 }])).toBe(2000);
    expect(avgOrderCents([])).toBeNull();
  });

  it('estadísticas: repetidores sobre compradores, consentimiento sobre todos', () => {
    const st = customerStats([person({ orders_count: 2, spent_cents: 20000 }), person({ orders_count: 1, spent_cents: 10000, marketing_consent: true }), person({})], NOW);
    expect(st).toMatchObject({ total: 3, repeaters: 1, repeatBp: 5000, avgSpentCents: 15000, consentBp: 3333 });
  });

  it('iniciales', () => {
    expect(initials('Lucía M.', '')).toBe('LM');
    expect(initials('', 'pau@correo.es')).toBe('PC');
  });
});

describe('fases de un custom', () => {
  it('sin presupuesto no hay señal; perder pide motivo; cobrado es final', () => {
    expect(canMove({ stage: 'presupuesto', quote_cents: null }, 'senal')).toEqual({ ok: false, error: 'quote_required' });
    expect(canMove({ stage: 'presupuesto', quote_cents: 1 }, 'senal')).toEqual({ ok: true });
    expect(canMove({ stage: 'briefing', quote_cents: null }, 'perdido')).toEqual({ ok: false, error: 'reason_required' });
    expect(canMove({ stage: 'briefing', quote_cents: null }, 'perdido', 'caro')).toEqual({ ok: true });
    expect(canMove({ stage: 'cobrado', quote_cents: 1 }, 'entregado')).toEqual({ ok: false, error: 'custom_closed' });
    expect(canMove({ stage: 'perdido', quote_cents: 1 }, 'produccion')).toEqual({ ok: false, error: 'reopen_to_solicitud' });
  });

  it('siguiente paso y código', () => {
    expect(nextStage('solicitud')).toBe('briefing');
    expect(nextStage('entregado')).toBe('cobrado');
    expect(nextStage('cobrado')).toBeNull();
    expect(nextStage('perdido')).toBe('solicitud');
    expect(customCode(14)).toBe('CU-014');
  });

  it('avisos: entrega cerca o presupuesto olvidado', () => {
    const base = demoCustoms(NOW).find((c) => c.id === 'cu-gira')!;
    expect(attention({ ...base, due_date: '2026-12-18' }, NOW)).toBe('Entrega en 3 días');
    expect(attention({ ...base, due_date: '2026-12-15' }, NOW)).toBe('Entrega hoy');
    expect(attention({ ...base, due_date: '2026-12-10' }, NOW)).toBe('Entrega pasada');
    const quote: CustomSummary = { ...base, stage: 'presupuesto', due_date: null, event_date: null, stage_changed_at: '2026-12-06T00:00:00Z' };
    expect(attention(quote, NOW)).toBe('Recordar presupuesto');
    expect(attention({ ...quote, stage: 'cobrado' }, NOW)).toBeNull();
  });

  it('embudo con los datos de ejemplo', () => {
    const p = pipelineStats(demoCustoms(NOW), NOW);
    expect(p.openCents).toBe(240000 + 190000 + 65000 + 145000);
    expect(p.avgTicketCents).toBe(160000);
    expect(p.lostThisQuarter).toBe(1);
    expect(p.topLostReason).toBe('Presupuesto alto');
  });

  it('cierre: solo cuentan como ganados los que llegaron a señal o más; un presupuesto guardado en briefing no', () => {
    const base = demoCustoms(NOW).find((c) => c.id === 'cu-gira')!;
    const c = (stage: CustomSummary['stage'], quote: number | null): CustomSummary => ({ ...base, id: `${stage}-${quote}`, stage, quote_cents: quote, created_at: '2026-12-01T00:00:00Z' });
    // 2 ganados (señal, cobrado), 1 perdido con presupuesto, 1 en briefing con presupuesto guardado,
    // 1 reabierto como solicitud que conserva su presupuesto, 1 perdido sin presupuesto.
    const list = [c('senal', 1000), c('cobrado', 1000), c('perdido', 1000), c('briefing', 1000), c('solicitud', 1000), c('perdido', null)];
    expect(pipelineStats(list, NOW).closeBp).toBe(6667);
    expect(pipelineStats([c('briefing', 1000)], NOW).closeBp).toBeNull();
    // Fuera de la ventana de 6 meses no cuenta.
    expect(pipelineStats([{ ...c('perdido', 1000), created_at: '2026-01-01T00:00:00Z' }, c('produccion', 1000)], NOW).closeBp).toBe(10000);
  });

  it('señal y pendiente: la señal por defecto es la mitad; cobrado no deja nada pendiente', () => {
    const base = demoCustom('cu-gira', NOW)!;
    expect(depositPlan({ ...base, quote_cents: 100000, deposit_cents: null, deposit_paid_at: null, paid_at: null })).toEqual({ depositCents: 50000, pendingCents: 100000 });
    expect(depositPlan({ ...base, quote_cents: 100000, deposit_cents: 30000, deposit_paid_at: '2026-12-01T00:00:00Z', paid_at: null })).toEqual({ depositCents: 30000, pendingCents: 70000 });
    expect(depositPlan({ ...base, quote_cents: 100000, deposit_cents: 30000, deposit_paid_at: '2026-12-01T00:00:00Z', paid_at: '2026-12-10T00:00:00Z' })).toEqual({ depositCents: 30000, pendingCents: 0 });
    expect(depositPlan({ ...base, quote_cents: null, deposit_cents: null, deposit_paid_at: null, paid_at: null })).toEqual({ depositCents: null, pendingCents: null });
  });

  it('margen real con la regla de Finanzas: precio sin IVA − material − horas reales × tarifa − comisión estimada', () => {
    const r = profitability(demoCustom('cu-gira', NOW)!);
    // Base de 1.450 € = 1.198,35 €; comisión 1,5 % de 1.450 € + 0,25 € = 22,00 €; gastado 220 € + 23 h × 12 € = 496 €.
    // (119835 − 49600 − 2200) / 119835 = 56,77 %.
    expect(r.realMarginBp).toBe(5677);
  });

  it('rentabilidad del encargo de la gira (diseño 08): 23 de 27 h, coste 496 €', () => {
    const r = profitability(demoCustom('cu-gira', NOW)!);
    expect(r.hoursReal).toBe(23);
    expect(r.hoursPlanned).toBe(27);
    expect(r.costCents).toBe(22000 + 23 * 1200);
    expect(r.plannedCostCents).toBe(22000 + 27 * 1200);
    expect(r.overrun).toEqual(['Chaqueta de escenario (+2 h)']);
    // Margen previsto (27 h, o las reales si se pasan del total): (119835 − 54400 − 2200) / 119835.
    expect(r.marginBp).toBe(5277);
  });

  it('el mismo custom da el mismo margen en la ficha del CRM y en Finanzas', () => {
    const c = { ...demoCustom('cu-gira', NOW)!, workshop_hours_unassigned: 0.5 };
    const r = profitability(c);
    const fin = marginOfCustom({ id: c.id, number: 19, paid_on: '2026-12-10', quote_cents: c.quote_cents!,
      material_cents: c.items.reduce((a, i) => a + i.material_cents, 0), minutes: Math.round(r.hoursReal * 60) }, c.workshop_rate_cents);
    expect(r.realMarginBp).toBe(fin.marginBp);
    expect(r.costCents).toBe(fin.materialsCents + fin.labourCents);
  });

  it('sin presupuesto: sin margen', () => {
    const c = demoCustom('cu-gira', NOW)!;
    expect(profitability({ ...c, quote_cents: null })).toMatchObject({ marginBp: null, realMarginBp: null, costCents: 22000 + 23 * 1200 });
  });

  it('las horas fichadas en el Taller en órdenes sin pieza también cuentan en la rentabilidad real', () => {
    const c = demoCustom('cu-gira', NOW)!;
    const r = profitability({ ...c, workshop_hours_unassigned: 1.5 });
    expect(r.hoursReal).toBe(24.5);
    expect(r.costCents).toBe(22000 + Math.round(24.5 * 1200));
    expect(profitability({ ...c, workshop_hours_unassigned: undefined }).hoursReal).toBe(23);
  });
});

describe('formularios del panel', () => {
  it('importes escritos a mano', () => {
    expect(euroInput('1.450')).toBe(145000);
    expect(euroInput('1.450,50 €')).toBe(145050);
    expect(euroInput('650')).toBe(65000);
    expect(euroInput('12.5')).toBe(1250);
    expect(euroInput('doce')).toBeNull();
  });

  it('líneas de presupuesto: ignora vacías, admite descuentos y señala la fila mala', () => {
    expect(readQuoteLines(form({ concepto_0: 'Diseño', importe_0: '400', concepto_2: 'Descuento amigo', importe_2: '-50' })))
      .toEqual({ ok: true, lines: [{ concept: 'Diseño', cents: 40000 }, { concept: 'Descuento amigo', cents: -5000 }] });
    expect(readQuoteLines(form({ concepto_0: 'Diseño', importe_0: 'mucho' }))).toEqual({ ok: false, row: 1 });
    expect(readQuoteLines(form({ importe_1: '20' }))).toEqual({ ok: false, row: 2 });
  });

  it('piezas: estado desconocido → en cola, horas en cuartos', () => {
    expect(readItems(form({ pieza_0: 'Chaqueta', estado_0: 'inventado', previstas_0: '12,3', reales_0: '', material_0: '120' })))
      .toEqual([{ name: 'Chaqueta', status: 'cola', hours_planned: 12.25, hours_real: 0, material_cents: 12000 }]);
  });

  it('piezas: conservan su id al guardarse (si es un id de verdad)', () => {
    const id = '0b6f3c1e-1111-4222-8333-944455556666';
    expect(readItems(form({ pieza_id_0: id, pieza_0: 'Chaqueta', pieza_id_1: 'inventado', pieza_1: 'Gorra' })).map((i) => i.id)).toEqual([id, undefined]);
  });

  it('señal: un importe ilegible es un error, no un borrado silencioso', () => {
    const base = { titulo: 'Gira' };
    expect(readCustomData(form({ ...base, senal: 'cincuenta' }))).toEqual({ ok: false, error: 'senal' });
    const empty = readCustomData(form({ ...base, senal: '' }));
    expect(empty.ok && empty.data.deposit_cents).toBeNull();
    const ok = readCustomData(form({ ...base, senal: '500' }));
    expect(ok.ok && ok.data.deposit_cents).toBe(50000);
  });

  it('errores de la base → código corto exacto (invalid_customer no es invalid_custom)', () => {
    expect(errorCode('invalid_customer')).toBe('invalid_customer');
    expect(errorCode('invalid_custom')).toBe('invalid_custom');
    expect(errorCode('invalid_quote')).toBe('invalid_quote');
    expect(errorCode('invalid_items')).toBe('invalid_items');
    expect(errorCode('duplicate key value violates unique constraint')).toBe('error');
  });

  it('euros del panel con punto de miles', async () => {
    const { euros } = await import('@/modules/crm/domain');
    expect([euros(640000), euros(145050), euros(65000), euros(-5000), euros(null)]).toEqual(['6.400 €', '1.450,50 €', '650 €', '−50 €', '—']);
  });

  it('etiquetas sin repetir', () => {
    expect(parseTags(' VIP, vip , Boda,, ')).toEqual(['VIP', 'Boda']);
  });
});

describe('preferencias del cliente', () => {
  it('filas clave/valor → objeto; las filas a medias se ignoran; la última clave repetida gana', () => {
    const p = readCustomer(form({
      pref_clave_0: ' Talla ', pref_valor_0: ' M ', pref_clave_1: 'Pago', pref_valor_1: '', pref_clave_2: '', pref_valor_2: 'huérfano',
      pref_clave_3: 'talla', pref_valor_3: 'L',
    })).preferences;
    expect(p).toEqual({ talla: 'L' });
    expect(readCustomer(form({ pref_clave_0: 'Colección', pref_valor_0: 'Organic Fusion' })).preferences).toEqual({ Colección: 'Organic Fusion' });
  });

  it('límites: 20 claves, 40 caracteres por clave y 200 por valor', () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < 25; i++) { many[`pref_clave_${i}`] = `clave ${i}`; many[`pref_valor_${i}`] = 'x'; }
    expect(Object.keys(readCustomer(form(many)).preferences)).toHaveLength(20);
    const long = readCustomer(form({ pref_clave_0: 'k'.repeat(60), pref_valor_0: 'v'.repeat(300) })).preferences;
    expect(Object.keys(long)[0]).toHaveLength(40);
    expect(Object.values(long)[0]).toHaveLength(200);
  });
});

describe('fechas en hora de Madrid (el servidor está en UTC)', () => {
  it('día, mes y hora de Madrid', () => {
    // 23:30 UTC del 31/12 → ya es 1 de enero en Madrid.
    expect(madrid(new Date('2026-12-31T23:30:00Z'))).toMatchObject({ year: 2027, month: 1, day: 1, hour: 0, weekday: 5 });
    // Verano: UTC+2.
    expect(madrid(new Date('2026-07-10T22:30:00Z'))).toMatchObject({ day: 11, hour: 0 });
  });

  it('«entrega hoy» y las fechas cortas siguen el día de Madrid', () => {
    const base = demoCustoms(NOW).find((c) => c.id === 'cu-gira')!;
    const lateNight = new Date('2026-12-15T23:30:00Z'); // 16/12 a las 00:30 en Madrid
    expect(attention({ ...base, due_date: '2026-12-16' }, lateNight)).toBe('Entrega hoy');
    expect(shortDate('2026-12-15T23:30:00Z')).toBe('16 dic');
    expect(shortDate('2026-12-16')).toBe('16 dic');
  });

  it('«este mes» de los clientes nuevos, en Madrid', () => {
    const newYear = new Date('2026-12-31T23:30:00Z'); // ya enero en Madrid
    const st = customerStats([person({ created_at: '2026-12-31T23:10:00Z' }), person({ created_at: '2026-12-31T10:00:00Z' })], newYear);
    expect(st.newThisMonth).toBe(1);
  });
});

