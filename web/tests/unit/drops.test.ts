import { describe, expect, it } from 'vitest';
import {
  BATCH_NAME_RE, dropDatesError, dropKpis, isoToMadridLocal, KEY_ALPHABET, keysCsv, madridLocalToIso, nextDrop, dropReminder, normalizeKey, formatKey,
  phaseSteps, PHASE_LABEL, waitlistCsv, crossSiteRequest, type DropFacts,
} from '@/modules/drops/domain';
import { readBatch, readDrop, readNotice } from '@/modules/drops/forms';
import { demoDrop, demoDrops } from '@/modules/drops/demo';
import { errorCode } from '@/modules/crm/errors';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const D = (o: Partial<DropFacts> = {}): DropFacts => ({
  id: 'd', slug: 'sweet-temptation', number: '02', name: 'Sweet Temptation', copy: '', draft: false,
  announce_at: '2026-12-10T09:00:00Z', key_opens_at: '2026-12-18T19:00:00Z', opens_at: '2026-12-20T19:00:00Z', archived_at: null,
  created_at: '2026-12-01T09:00:00Z', phase: 'llave', sold_out: false, pieces: 9, units_available: 64, units_sold: 0, revenue_cents: 0,
  potential_cents: 512000, waitlist_consent: 214, waitlist_total: 214, keys_used: 12, keys_total: 40, notice: null, ...o,
});

describe('fechas de un drop (mismas reglas que private.drop_dates_error)', () => {
  const ok = { draft: false, announce_at: '2026-12-10T09:00:00Z', key_opens_at: '2026-12-18T19:00:00Z', opens_at: '2026-12-20T19:00:00Z', archived_at: null };
  it('en orden: anuncio ≤ llave < apertura < archivo', () => {
    expect(dropDatesError(ok)).toBeNull();
    expect(dropDatesError({ ...ok, archived_at: '2027-01-20T19:00:00Z' })).toBeNull();
    expect(dropDatesError({ ...ok, key_opens_at: ok.announce_at })).toBeNull();
  });
  it('fuera de orden', () => {
    expect(dropDatesError({ ...ok, announce_at: '2026-12-19T09:00:00Z' })).toBe('dates_order');
    expect(dropDatesError({ ...ok, key_opens_at: ok.opens_at })).toBe('dates_order');
    expect(dropDatesError({ ...ok, archived_at: ok.opens_at })).toBe('dates_order');
    expect(dropDatesError({ ...ok, key_opens_at: null, announce_at: '2026-12-21T09:00:00Z' })).toBe('dates_order');
  });
  it('la llave necesita anuncio y apertura; el archivo, apertura', () => {
    expect(dropDatesError({ ...ok, announce_at: null })).toBe('key_needs_announce');
    expect(dropDatesError({ ...ok, opens_at: null })).toBe('key_needs_open');
    expect(dropDatesError({ ...ok, key_opens_at: null, opens_at: null, archived_at: '2027-01-01T00:00:00Z' })).toBe('archive_needs_open');
  });
  it('fuera de borrador hace falta una fecha en la que se vea', () => {
    const none = { draft: false, announce_at: null, key_opens_at: null, opens_at: null, archived_at: null };
    expect(dropDatesError(none)).toBe('publish_needs_date');
    expect(dropDatesError({ ...none, draft: true })).toBeNull();
    expect(dropDatesError({ ...none, opens_at: '2026-12-20T19:00:00Z' })).toBeNull();
  });
});

describe('línea de fases del canvas', () => {
  it('con llave: borrador y anunciado hechos, llave en curso, el resto pendiente', () => {
    const s = phaseSteps(D());
    expect(s.map((x) => x.label)).toEqual(['Borrador', 'Anunciado', 'Con llave', 'Abierto', 'Agotado', 'Archivo']);
    expect(s.map((x) => x.state)).toEqual(['done', 'done', 'now', 'todo', 'todo', 'todo']);
    expect(s.map((x) => x.when)).toEqual(['1 dic', '10 dic', '18 dic · 20:00', '20 dic · 20:00', 'automático', 'sin fecha']);
  });
  it('sin fase de llave: se salta («sin llave») y no cuenta como hecha', () => {
    const s = phaseSteps(D({ phase: 'abierto', key_opens_at: null }));
    expect(s[2]).toMatchObject({ label: 'Con llave', state: 'skip', when: 'sin llave' });
    expect(s[3]!.state).toBe('now');
  });
  it('archivo: todo hecho menos agotado si nunca se agotó', () => {
    const s = phaseSteps(D({ phase: 'archivo', archived_at: '2027-01-10T19:00:00Z' }));
    expect(s.map((x) => x.state)).toEqual(['done', 'done', 'done', 'done', 'skip', 'now']);
    expect(s[5]!.when).toBe('10 ene · 20:00');
  });
  it('borrador: solo el primero', () => {
    expect(phaseSteps(D({ phase: 'borrador', draft: true })).map((x) => x.state)).toEqual(['now', 'todo', 'todo', 'todo', 'todo', 'todo']);
  });
  it('etiquetas de fase', () => {
    expect(PHASE_LABEL.llave).toBe('Con llave');
    expect(PHASE_LABEL.abierto).toBe('Abierto');
  });
});

describe('KPIs y drop próximo', () => {
  it('vendido en % de lo que había (vendidas + disponibles)', () => {
    expect(dropKpis(D({ phase: 'abierto', units_sold: 41, units_available: 23 }))).toMatchObject({ unitsTotal: 64, soldBp: 6406 });
    expect(dropKpis(D({ units_sold: 0, units_available: 0 })).soldBp).toBeNull();
  });
  it('el próximo en abrir que no es borrador ni ha abierto ya', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    const list = [
      D({ id: 'a', phase: 'abierto', opens_at: '2026-11-08T19:00:00Z' }),
      D({ id: 'b', opens_at: '2027-02-01T19:00:00Z', phase: 'anunciado' }),
      D({ id: 'c' }),
      D({ id: 'e', draft: true, phase: 'borrador', opens_at: '2026-12-16T19:00:00Z' }),
    ];
    expect(nextDrop(list, now)?.id).toBe('c');
    expect(nextDrop([list[0]!], now)).toBeNull();
  });
});

describe('recordatorio del Inicio', () => {
  it('fecha de apertura, lista de espera con consentimiento y estado del aviso', () => {
    const d = D({ opens_at: '2026-12-20T19:00:00Z', waitlist_consent: 214, notice: null });
    expect(dropReminder(d)).toEqual({ title: 'Sweet Temptation abre el 20 dic', detail: '214 personas en lista de espera. Aviso sin programar.' });
    expect(dropReminder({ ...d, waitlist_consent: 1 }).detail).toMatch(/^1 persona en lista/);
    expect(dropReminder({ ...d, waitlist_consent: 0 }).detail).toMatch(/^Nadie en lista/);
    const programado = dropReminder({ ...d, notice: { subject: 'x', scheduled_for: '2026-12-19T10:00:00Z', updated_at: '2026-12-15T10:00:00Z' } });
    expect(programado.detail).toContain('Aviso programado para el 19 dic (envío real no activo).');
  });
});

describe('códigos de llave', () => {
  it('alfabeto sin ambiguos (32 signos, sin 0 O 1 I)', () => {
    expect(KEY_ALPHABET).toHaveLength(32);
    expect(KEY_ALPHABET).not.toMatch(/[01IO]/);
  });
  it('normaliza lo que escribe la gente', () => {
    expect(normalizeKey(' k7mx2-qrpwz ')).toBe('K7MX2QRPWZ');
    expect(normalizeKey('K7MX2 QRPWZ')).toBe('K7MX2QRPWZ');
    expect(normalizeKey('x'.repeat(200))).toHaveLength(40);
    expect(formatKey('K7MX2QRPWZ')).toBe('K7MX2-QRPWZ');
  });
  it('nombre de lote tipo ST-TIKTOK', () => {
    expect(BATCH_NAME_RE.test('ST-TIKTOK')).toBe(true);
    expect(BATCH_NAME_RE.test('st tiktok')).toBe(false);
  });
});

describe('CSV a prueba de fórmulas', () => {
  it('llaves de un lote', () => {
    const csv = keysCsv('ST-TIKTOK', ['K7MX2QRPWZ', 'AAAAA22222']);
    expect(csv.startsWith('\uFEFFLote;Código\r\n')).toBe(true);
    expect(csv).toContain('ST-TIKTOK;K7MX2-QRPWZ\r\n');
  });
  it('lista de espera: email y fecha, y nada que empiece por = + - @', () => {
    const csv = waitlistCsv([{ email: '=cmd@x.es', created_at: '2026-12-11T10:00:00Z' }, { email: 'ana@x.es', created_at: '2026-12-12T23:30:00Z' }]);
    expect(csv).toContain("'=cmd@x.es;11/12/2026");
    expect(csv).toContain('ana@x.es;13/12/2026');
  });
});

describe('exportar: solo desde el propio panel', () => {
  it('un enlace desde otra web no dispara la exportación', () => {
    expect(crossSiteRequest('cross-site')).toBe(true);
    expect(crossSiteRequest('same-site')).toBe(true);
    expect(crossSiteRequest('same-origin')).toBe(false);
    expect(crossSiteRequest('none')).toBe(false);
    expect(crossSiteRequest(null)).toBe(false);
  });
});

describe('hora de Madrid en los formularios', () => {
  it('ida y vuelta en invierno y en verano', () => {
    expect(madridLocalToIso('2026-12-20T20:00')).toBe('2026-12-20T19:00:00.000Z');
    expect(madridLocalToIso('2026-07-01T20:00')).toBe('2026-07-01T18:00:00.000Z');
    expect(isoToMadridLocal('2026-12-20T19:00:00Z')).toBe('2026-12-20T20:00');
    expect(madridLocalToIso('')).toBeNull();
    expect(madridLocalToIso('mañana')).toBe('invalid');
  });
});

describe('formularios', () => {
  const base = { nombre: 'Sweet Temptation', numero: '02', slug: '', texto: 'Dulce.', anuncio: '2026-12-10T10:00', llave: '2026-12-18T20:00', apertura: '2026-12-20T20:00', archivo: '' };
  it('drop: slug desde el nombre, fechas en UTC, borrador', () => {
    const r = readDrop(form({ ...base, borrador: '1' }));
    expect(r).toEqual({ ok: true, data: {
      name: 'Sweet Temptation', number: '02', slug: 'sweet-temptation', copy: 'Dulce.', draft: true,
      announce_at: '2026-12-10T09:00:00.000Z', key_opens_at: '2026-12-18T19:00:00.000Z', opens_at: '2026-12-20T19:00:00.000Z', archived_at: null,
    } });
  });
  it('drop: errores', () => {
    expect(readDrop(form({ ...base, nombre: '' }))).toEqual({ ok: false, error: 'invalid_name' });
    expect(readDrop(form({ ...base, numero: 'dos' }))).toEqual({ ok: false, error: 'invalid_number' });
    expect(readDrop(form({ ...base, apertura: 'nunca' }))).toEqual({ ok: false, error: 'invalid_date' });
    expect(readDrop(form({ ...base, llave: '2026-12-21T20:00' }))).toEqual({ ok: false, error: 'dates_order' });
  });
  it('lote', () => {
    expect(readBatch(form({ lote: 'st-tiktok', canal: 'TikTok', usos: '25', llaves: '1', caduca: '2026-12-20T20:00' }))).toEqual({ ok: true, data: {
      name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 25, count: 1, expires_at: '2026-12-20T19:00:00.000Z',
    } });
    expect(readBatch(form({ lote: 'ST', canal: 'TikTok', usos: '0', llaves: '1' }))).toEqual({ ok: false, error: 'invalid_batch' });
    expect(readBatch(form({ lote: 'ST', canal: 'TikTok', usos: '1', llaves: '501' }))).toEqual({ ok: false, error: 'invalid_batch' });
    expect(readBatch(form({ lote: 'ñ ñ', canal: 'TikTok', usos: '1', llaves: '1' }))).toEqual({ ok: false, error: 'invalid_batch' });
  });
  it('aviso: asunto y fecha prevista', () => {
    expect(readNotice(form({ asunto: ' Abrimos Sweet Temptation. Lo sentimos. ', fecha: '2026-12-18T20:00' }))).toEqual({ ok: true, data: { subject: 'Abrimos Sweet Temptation. Lo sentimos.', scheduled_for: '2026-12-18T19:00:00.000Z' } });
    expect(readNotice(form({ asunto: '', fecha: '' }))).toEqual({ ok: false, error: 'invalid_notice' });
  });
});

describe('demo (canvas)', () => {
  it('Sweet Temptation con llave y Organic Fusion abierto, con las cifras del diseño', () => {
    const list = demoDrops();
    const st = list.drops.find((d) => d.slug === 'sweet-temptation')!;
    expect(st).toMatchObject({ phase: 'llave', pieces: 9, waitlist_consent: 214, keys_used: 12, keys_total: 40, potential_cents: 512000 });
    expect(dropKpis(st).unitsTotal).toBe(64);
    const of = list.drops.find((d) => d.slug === 'organic-fusion')!;
    expect(of).toMatchObject({ phase: 'abierto', units_sold: 41, revenue_cents: 341000 });
    expect(dropKpis(of).soldBp).toBe(6406);
  });
  it('ficha con los dos lotes del canvas', () => {
    const d = demoDrop('sweet-temptation')!;
    expect(d.batches.map((b) => [b.name, b.used, b.total, b.channel])).toEqual([['ST-TIKTOK', 9, 25, 'TikTok'], ['ST-CLIENTES', 3, 15, 'Correo']]);
    expect(d.notice?.subject).toBe('Abrimos Sweet Temptation. Lo sentimos.');
    expect(demoDrop('no-existe')).toBeNull();
  });
});

describe('errores de la base', () => {
  it('conoce los códigos nuevos', () => {
    for (const c of ['dates_order', 'key_needs_open', 'key_needs_announce', 'archive_needs_open', 'publish_needs_date', 'invalid_drop', 'invalid_number',
      'number_taken', 'unknown_drop', 'archive_not_open', 'invalid_batch', 'batch_taken', 'no_key_phase', 'drop_archived', 'unknown_batch', 'invalid_notice', 'invalid_date',
      'key_collision', 'not_in_waitlist', 'no_key_secret'])
      expect(errorCode(c)).toBe(c);
  });
});

describe('tienda: cookie de permisos, sesión y mensajes', async () => {
  const { addGrant, parseGrants, sessionIdOf, keyCode, waitlistCode, KEY_MESSAGES, WAITLIST_MESSAGES, MAX_GRANTS } = await import('@/modules/drops/store');
  const tok = (c: string) => c.repeat(64);
  it('la cookie solo admite tokens con forma de token, como mucho 5, el nuevo primero', () => {
    expect(parseGrants(`${tok('a')}.basura.${tok('b')}`)).toEqual([tok('a'), tok('b')]);
    expect(parseGrants(undefined)).toEqual([]);
    let list: string[] = [];
    for (const c of 'abcdef0') list = addGrant(list, tok(c));
    expect(list).toHaveLength(MAX_GRANTS);
    expect(list[0]).toBe(tok('0'));
    expect(addGrant([tok('a'), tok('b')], tok('b'))).toEqual([tok('b'), tok('a')]);
    expect(addGrant([tok('a')], 'no')).toEqual([tok('a')]);
  });
  it('sesión del freno: id aleatorio en cookie; si no hay o no tiene forma de id, uno nuevo', () => {
    expect(sessionIdOf(tok('a'))).toEqual({ id: tok('a'), fresh: false });
    const n = sessionIdOf(undefined);
    expect(n.fresh).toBe(true);
    expect(n.id).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionIdOf('203.0.113.7').fresh).toBe(true);
    expect(sessionIdOf(null).id).not.toBe(n.id);
  });
  it('mensajes claros para cada caso, y lo desconocido como error genérico', () => {
    for (const k of ['key_invalid', 'key_expired', 'key_used_up', 'not_key_phase', 'rate_limited']) expect(KEY_MESSAGES[keyCode(k)]).toBeTruthy();
    expect(KEY_MESSAGES.no_disponible).toBeTruthy();
    expect(keyCode('otra cosa')).toBe('error');
    expect(waitlistCode('consent_required')).toBe('consent_required');
    expect(waitlistCode('lo que sea')).toBe('error');
    expect(Object.keys(WAITLIST_MESSAGES)).toEqual(expect.arrayContaining(['pendiente', 'invalid_email', 'consent_required', 'waitlist_closed', 'rate_limited',
      'no_disponible', 'correo_error', 'error']));
    expect(WAITLIST_MESSAGES.pendiente).toMatch(/confirm/);
  });
});

describe('CatalogView: fase «llave» con permiso', async () => {
  const { CatalogView } = await import('@/modules/catalog/view');
  const { seedData } = await import('@/modules/catalog/seed-source');
  const view = new CatalogView(seedData(), new Date('2026-12-17T12:00:00Z'));
  const locked = view.dropBySlug('locked-drop')!;
  const hoodie = view.productBySlug('hoodie-pompa-repeat')!;
  it('sin permiso no se compra; con permiso de ese drop sí; uno de otro drop no sirve', () => {
    expect(view.phaseOf(locked)).toBe('llave');
    expect(view.purchasable(hoodie)).toBe(false);
    expect(view.purchasable(hoodie, new Set([locked.id]))).toBe(true);
    expect(view.purchasable(hoodie, new Set(['otro']))).toBe(false);
  });
  it('un drop anunciado no se abre con ningún permiso', () => {
    const visual = view.dropBySlug('visual-pack-001')!;
    expect(view.canBuyDrop(visual, new Set([visual.id]))).toBe(false);
  });
});
