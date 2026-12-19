/*
 * Datos de EJEMPLO del panel (los del diseño «Back-office y CRM»). Solo se usan
 * en modo demo, sin Supabase: nadie real, nada se guarda.
 */
import type { CustomDetail, CustomerDetail, CustomerFacts, CustomSummary, Stage } from './domain';
import type { PaymentLinkRow } from './payment-link';

const day = 86_400_000;
const at = (now: Date, daysAgo: number) => new Date(now.getTime() - daysAgo * day).toISOString();
const dateIn = (now: Date, days: number) => new Date(now.getTime() + days * day).toISOString().slice(0, 10);

type Row = [id: string, name: string, email: string, kind: CustomerFacts['kind'], orders: number, spent: number,
  lastOrder: number | null, customs: number, wait: number, tags: string[], consent: boolean, created: number, contact: number];

const ROWS: Row[] = [
  ['c-lucia', 'Lucía M.', 'lucia.m@correo.es', 'particular', 4, 40200, 0, 0, 1, ['Organic Fusion', 'Talla M'], true, 42, 0],
  ['c-iker', 'Iker S.', 'iker.s@correo.es', 'particular', 2, 14300, 1, 0, 1, ['A revisar'], true, 30, 0],
  ['c-artista', '[Artista] · management', 'management@ejemplo.es', 'artista', 0, 385000, null, 3, 0, ['VIP'], false, 200, 1],
  ['c-marta', 'Marta R.', 'marta.r@correo.es', 'particular', 0, 0, null, 1, 0, ['Boda', 'Nuevo'], true, 1, 1],
  ['c-estudio', 'Estudio [X]', 'hola@estudio.example', 'empresa', 0, 0, null, 1, 0, ['Evento', 'Equipo'], true, 3, 3],
  ['c-noa', 'Noa F.', 'noa.f@correo.es', 'particular', 1, 12300, 0, 0, 0, ['Baleares'], true, 0, 0],
  ['c-pau', 'Pau D.', 'pau.d@correo.es', 'particular', 0, 0, null, 0, 1, [], true, 31, 31],
  ['c-elena', 'Elena B.', 'elena.b@correo.es', 'particular', 2, 18900, 210, 0, 0, ['Dormida'], true, 260, 210],
  ['c-dani', 'Dani L.', 'dani.l@correo.es', 'particular', 1, 6500, 60, 1, 0, [], false, 80, 2],
  ['c-restaurante', 'Restaurante [X]', 'sala@restaurante.example', 'empresa', 0, 0, null, 1, 0, ['Evento'], false, 12, 9],
  ['c-marca', 'Marca [X]', 'eventos@marca.example', 'empresa', 0, 160000, null, 1, 0, ['Evento'], true, 40, 10],
];

export function demoCustomers(now: Date = new Date()): CustomerFacts[] {
  return ROWS.map(([id, name, email, kind, orders, spent, lastOrder, customs, wait, tags, consent, created, contact]) => ({
    id, name, email, kind, tags, phone: null, city: null, source: 'ejemplo', anonymized: false,
    orders_count: orders, spent_cents: spent, last_order_at: lastOrder == null ? null : at(now, lastOrder),
    customs_count: customs, customs_open: customs, waitlist_count: wait,
    marketing_consent: consent, consent_at: consent ? at(now, created) : null,
    created_at: at(now, created), last_contact_at: at(now, contact),
  }));
}

type C = [id: string, n: number, customer: string, title: string, stage: Stage, quote: number | null, event: string | null,
  eventIn: number | null, opened: number, changed: number, done: number, total: number, lost?: string];

const CUSTOMS: C[] = [
  ['cu-boda', 18, 'c-marta', 'Vestido de boda · espalda bordada', 'solicitud', null, 'Boda', 89, 1, 1, 0, 0],
  ['cu-baile', 17, 'c-estudio', 'Chaquetas para un equipo de baile', 'solicitud', null, 'Actuación', 48, 3, 3, 0, 0],
  ['cu-alfombra', 16, 'c-artista', 'Look de alfombra roja', 'presupuesto', 240000, 'Gala', 40, 9, 5, 0, 0],
  ['cu-uniformes', 15, 'c-restaurante', 'Uniformes de sala', 'presupuesto', 190000, 'Apertura', 47, 12, 9, 0, 0],
  ['cu-chaqueta', 19, 'c-dani', 'Chaqueta pintada a mano', 'senal', 65000, 'Cumpleaños', 25, 6, 2, 0, 1],
  ['cu-gira', 14, 'c-artista', 'Gira [Artista] · 4 piezas', 'produccion', 145000, 'Gira · 6 conciertos', 3, 25, 18, 2, 4],
  ['cu-sudaderas', 12, 'c-marca', 'Sudaderas evento lanzamiento', 'cobrado', 160000, 'Lanzamiento', -10, 40, 10, 6, 6],
  ['cu-perdido', 11, 'c-estudio', 'Camisetas de merchandising', 'perdido', 90000, null, null, 70, 50, 0, 0, 'Presupuesto alto'],
];

export function demoCustoms(now: Date = new Date()): CustomSummary[] {
  const people = new Map(demoCustomers(now).map((c) => [c.id, c]));
  return CUSTOMS.map(([id, number, cid, title, stage, quote, event, eventIn, opened, changed, done, total, lost]) => {
    const p = people.get(cid)!;
    return {
      id, number, title, stage, request_type: null, event_label: event,
      event_date: eventIn == null ? null : dateIn(now, eventIn), due_date: eventIn == null ? null : dateIn(now, eventIn - 2 > 0 ? eventIn - 2 : eventIn),
      quote_cents: quote, deposit_cents: quote ? Math.round(quote / 2) : null,
      deposit_paid_at: ['senal', 'produccion', 'entregado', 'cobrado'].includes(stage) ? at(now, changed) : null,
      delivered_at: stage === 'cobrado' ? at(now, changed + 2) : null, paid_at: stage === 'cobrado' ? at(now, changed) : null,
      lost_reason: lost ?? null, confidential_until: id === 'cu-gira' ? dateIn(now, 40) : null, budget_hint: null,
      stage_changed_at: at(now, changed), created_at: at(now, opened), updated_at: at(now, changed),
      customer: { id: p.id, name: p.name, email: p.email, kind: p.kind, tags: p.tags },
      items_total: total, items_done: done,
    };
  });
}

export function demoCustom(id: string, now: Date = new Date()): CustomDetail | null {
  const s = demoCustoms(now).find((c) => c.id === id);
  if (!s) return null;
  const gira = id === 'cu-gira';
  return {
    ...s,
    brief: gira
      ? '[Resumen del encargo: qué piezas, en qué tejido, qué estampado de la casa y qué cambios pide el artista.]'
      : '[Briefing de ejemplo.]',
    workshop_rate_cents: 1200,
    quote_lines: gira
      ? [{ concept: 'Diseño y patronaje', cents: 40000 }, { concept: 'Confección 27 h', cents: 65000 }, { concept: 'Materiales', cents: 25000 }, { concept: 'Urgencia', cents: 15000 }]
      : s.quote_cents ? [{ concept: 'Pieza a medida', cents: s.quote_cents }] : [],
    items: gira
      ? [
          { name: 'Chaqueta de escenario', status: 'terminada', hours_planned: 12, hours_real: 14, material_cents: 12000 },
          { name: 'Pantalón a juego', status: 'terminada', hours_planned: 6, hours_real: 6, material_cents: 4500 },
          { name: 'Camiseta estampada × 2', status: 'estampado', hours_planned: 5, hours_real: 3, material_cents: 3000 },
          { name: 'Pañuelo bordado', status: 'cola', hours_planned: 4, hours_real: 0, material_cents: 2500 },
        ]
      : [],
    events: gira
      ? [
          { kind: 'nota', body: 'Management confirma colores. Pide no publicar nada hasta la fecha de confidencialidad.', created_at: at(now, 3), author: 'Albert' },
          { kind: 'pago', body: 'Señal de 725 € recibida por transferencia.', created_at: at(now, 17), author: 'Albert' },
        ]
      : [{ kind: 'web', body: 'Solicitud de ejemplo recibida desde el formulario de la web.', created_at: s.created_at, author: null }],
  };
}

export function demoCustomer(id: string, now: Date = new Date()): CustomerDetail | null {
  const c = demoCustomers(now).find((x) => x.id === id);
  if (!c) return null;
  const lucia = id === 'c-lucia';
  return {
    ...c,
    phone: lucia ? '600 000 000' : null, city: lucia ? 'Valencia' : null,
    preferences: lucia ? { Talla: 'M · hoodies holgados', Colección: 'Organic Fusion', 'Llegó por': 'Llave de TikTok' } : {},
    orders: lucia
      ? [
          { id: 'o1', number: 1045, status: 'paid', total_cents: 12400, created_at: at(now, 0), lines: 'Hoodie Organic Fusion · M' },
          { id: 'o2', number: 1021, status: 'delivered', total_cents: 6500, created_at: at(now, 17), lines: 'Camiseta Organic Fusion · M' },
          { id: 'o3', number: 1009, status: 'delivered', total_cents: 12500, created_at: at(now, 33), lines: 'Gorro + pañuelo' },
          { id: 'o4', number: 1001, status: 'delivered', total_cents: 8800, created_at: at(now, 37), lines: 'Lámina A3' },
        ]
      : [],
    customs: demoCustoms(now).filter((x) => x.customer.id === id).map((x) => ({
      id: x.id, number: x.number, title: x.title, stage: x.stage, quote_cents: x.quote_cents, created_at: x.created_at, updated_at: x.updated_at,
    })),
    waitlist: c.waitlist_count ? [{ drop: 'Sweet Temptation', created_at: at(now, 5), consent: c.marketing_consent }] : [],
    consents: c.marketing_consent
      ? [{ granted: true, source: 'lista de espera', wording: 'Casilla aparte y explícita al apuntarse a la lista de espera: acepta recibir comunicaciones de SOAPBRXND.', at: c.consent_at ?? at(now, 5) }]
      : [],
    notes: lucia ? [{ id: 'n1', body: 'Compra siempre en la primera hora del drop. Pidió aviso si vuelve la camiseta en L.', created_at: at(now, 4), author: 'Albert' }] : [],
  };
}

/**
 * Enlaces de pago de EJEMPLO (modo demo): uno vigente para la señal del «Look de alfombra roja», creado
 * por Albert (el dueño de la demo). La URL no lleva a ningún sitio: es de ejemplo, no un enlace de Stripe.
 */
export function demoPaymentLinks(id: string, now: Date = new Date()): PaymentLinkRow[] {
  if (id !== 'cu-alfombra') return [];
  return [{
    id: 'pl-ejemplo', kind: 'senal', amount_cents: 120000, url: 'https://buy.stripe.com/test_EJEMPLO', stripe_link_id: 'plink_EJEMPLO',
    active: true, created_at: at(now, 2), created_by: 'Albert', deactivated_at: null, deactivated_by: null, paid_at: null, paid_cents: null, refunded_cents: 0,
  }];
}
