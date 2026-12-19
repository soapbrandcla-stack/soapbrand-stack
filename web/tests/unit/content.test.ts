/*
 * Contenido web (13): reglas puras de los textos de la tienda (lista cerrada de
 * claves, texto plano, límites, recorte de espacios, obligatorios), estado de
 * cada sección y lectura del formulario. Lo mismo se repite en SQL
 * (tests/unit/db/content.test.ts comprueba que coinciden).
 */
import { describe, expect, it } from 'vitest';
import {
  CONTENT_ERROR_TEXT, CONTENT_FIELDS, CONTENT_SECTIONS, EDITABLE_KEYS, cleanText, dateTimeShort, fieldOf, mergeTexts, paragraphs, parseSection, sectionOf, sectionView, sectionWhen,
  textLength, validateText, type ContentRow,
} from '@/modules/content/domain';
import { breaker } from '@/modules/content/breaker';
import { planSave, readSection, seenName } from '@/modules/content/forms';
import { SPACE_CORPUS } from './content-spaces';
import { ESLOGAN } from '@/data/expediente';
import { COLECCIONES } from '@/data/colecciones';

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe('secciones y campos (canvas Contenido.dc.html)', () => {
  it('las 8 secciones del canvas, en su orden y con sus nombres', () => {
    expect(CONTENT_SECTIONS.map((s) => [s.id, s.label])).toEqual([
      ['portada', 'Portada'], ['colecciones', 'Colecciones'], ['bio', 'Biografía'], ['grafico', 'Diseño gráfico'],
      ['archivo', 'Archivo'], ['customs', 'Customs'], ['micro', 'Botones y errores'], ['legal', 'Legales'],
    ]);
    expect(sectionOf('micro').title).toBe('Botones, errores y vacíos');
  });

  it('etiquetas y pistas literales del canvas', () => {
    const portada = sectionOf('portada').fields;
    expect(portada.map((f) => [f.label, f.hint])).toEqual([
      ['Eslogan del neón', 'Es un SVG: cambiarlo pide un neón nuevo.'],
      ['Texto de entrada', 'Máx. 140 caracteres.'],
      ['Botón principal', 'Lleva al Market.'],
    ]);
    expect(sectionOf('micro').fields.map((f) => f.label)).toEqual(['Bolsa vacía', 'Error 404', 'Error de pago']);
    expect(fieldOf('micro.pago')!.hint).toBe('Pago: siempre claro y sin bromas.');
    expect(sectionOf('customs').fields.map((f) => f.hint)).toEqual(['El formulario crea una solicitud en Customs.', 'Confirmación en pantalla.']);
  });

  it('los valores por defecto son los textos que hoy tiene la tienda en el código', () => {
    expect(fieldOf('portada.eslogan')!.fallback).toBe(ESLOGAN);
    expect(fieldOf('portada.boton')!.fallback).toBe('Ver lo que queda');
    expect(fieldOf('colecciones.organic-fusion')!.fallback).toBe(COLECCIONES.find((c) => c.slug === 'organic-fusion')!.resumen);
    expect(fieldOf('colecciones.sweet-temptation')!.fallback).toBe(COLECCIONES.find((c) => c.slug === 'sweet-temptation')!.resumen);
    expect(fieldOf('micro.bolsa-vacia')!.fallback).toBe('Todavía no hay nada dentro.');
    expect(fieldOf('customs.enviado')!.fallback).toBe('Recibido. Lo leeré cuando me recupere. Te escribo a tu email.');
  });

  it('cada valor por defecto cumple sus propias reglas (la tienda no se rompe con lo de siempre)', () => {
    for (const f of CONTENT_FIELDS.filter((x) => !x.readOnly)) {
      expect(validateText(f.key, f.fallback), f.key).toEqual({ ok: true, value: f.fallback });
    }
  });

  it('el eslogan del neón es de solo lectura y los legales no se editan aquí', () => {
    expect(fieldOf('portada.eslogan')!.readOnly).toBe(true);
    expect(EDITABLE_KEYS).not.toContain('portada.eslogan');
    expect(sectionOf('legal').fields).toEqual([]);
    expect(sectionOf('legal').legal!.map((l) => l.href)).toContain('/legal/condiciones');
    expect(EDITABLE_KEYS.every((k) => !k.startsWith('legal.'))).toBe(true);
  });

  it('lista cerrada de claves editables', () => {
    expect(EDITABLE_KEYS).toEqual([
      'portada.entrada', 'portada.boton', 'colecciones.organic-fusion', 'colecciones.sweet-temptation', 'bio.quienes', 'grafico.intro',
      'archivo.intro', 'customs.llamada', 'customs.enviado', 'micro.bolsa-vacia', 'micro.404', 'micro.pago',
    ]);
  });

  it('una sección desconocida cae en Portada', () => {
    expect(parseSection('nada').id).toBe('portada');
    expect(parseSection(undefined).id).toBe('portada');
    expect(parseSection('micro').id).toBe('micro');
  });
});

describe('cleanText: recorte de espacios', () => {
  it('una línea: espacios y saltos de línea seguidos se quedan en uno y se recortan los bordes', () => {
    expect(cleanText('portada.boton', '  Ver   lo\n que\tqueda  ')).toBe('Ver lo que queda');
  });
  it('varios párrafos (biografía): se respetan los párrafos y se limpian los espacios de cada línea', () => {
    expect(cleanText('bio.quienes', '  Uno  dos \r\n\r\n\r\n\r\n  Tres\t  cuatro  \n')).toBe('Uno dos\n\nTres cuatro');
  });
  it('espacios Unicode (espacio duro, U+2000…, U+3000, BOM…): el corpus común con SQL', () => {
    for (const [key, raw, out] of SPACE_CORPUS) expect(cleanText(key, raw), JSON.stringify(raw)).toBe(out);
  });
  it('con un espacio duro, el texto publicado sigue saliendo en la tienda (ya viene limpio)', () => {
    const v = cleanText('portada.boton', 'Ver\u00a0el Market');
    expect(mergeTexts({ 'portada.boton': v })['portada.boton']).toBe('Ver el Market');
  });
});

describe('validateText: reglas por campo (repetidas en SQL)', () => {
  it('clave fuera de la lista o de solo lectura', () => {
    expect(validateText('portada.titulo', 'Hola')).toEqual({ ok: false, error: 'unknown_content' });
    expect(validateText('portada.eslogan', 'Otro neón')).toEqual({ ok: false, error: 'unknown_content' });
    expect(validateText('legal.condiciones', 'Texto')).toEqual({ ok: false, error: 'unknown_content' });
  });
  it('sin HTML ni entidades: solo texto plano', () => {
    for (const bad of ['<b>Hola</b>', 'Hola <script>alert(1)</script>', 'a</p>', '<!-- x -->', 'Ver &amp; comprar', 'x&#60;y', '<img src=x onerror=1>']) {
      expect(validateText('portada.entrada', bad), bad).toEqual({ ok: false, error: 'content_html' });
    }
    // Signos sueltos sí: no son etiquetas.
    expect(validateText('portada.entrada', 'Precio < 100 € & envío > 0, <3')).toEqual({ ok: true, value: 'Precio < 100 € & envío > 0, <3' });
  });
  it('sin caracteres de control', () => {
    expect(validateText('portada.entrada', 'Hola\u0007')).toEqual({ ok: false, error: 'content_html' });
  });
  it('140 caracteres como mucho en «Texto de entrada» (cuenta letras, no bytes)', () => {
    expect(validateText('portada.entrada', 'ñ'.repeat(140)).ok).toBe(true);
    expect(validateText('portada.entrada', 'ñ'.repeat(141))).toEqual({ ok: false, error: 'content_too_long' });
    expect(textLength('🧼a')).toBe(2);
    expect(fieldOf('portada.entrada')!.max).toBe(140);
  });
  it('límite razonable en cada campo', () => {
    for (const f of CONTENT_FIELDS.filter((x) => !x.readOnly)) {
      expect(f.max, f.key).toBeGreaterThanOrEqual(30);
      expect(f.max, f.key).toBeLessThanOrEqual(1500);
      expect(validateText(f.key, 'x'.repeat(f.max + 1)), f.key).toEqual({ ok: false, error: 'content_too_long' });
    }
  });
  it('obligatorios: no pueden quedar vacíos (el error de pago, el primero)', () => {
    expect(validateText('micro.pago', '   ')).toEqual({ ok: false, error: 'content_required' });
    expect(validateText('portada.boton', '')).toEqual({ ok: false, error: 'content_required' });
    expect(fieldOf('micro.pago')!.required).toBe(true);
    expect(fieldOf('micro.pago')!.warning).toBe('Pago: siempre claro y sin bromas');
  });
  it('opcionales: vacío vale (la tienda no pinta ese párrafo)', () => {
    expect(validateText('grafico.intro', '  ')).toEqual({ ok: true, value: '' });
    expect(fieldOf('grafico.intro')!.required).toBe(false);
  });
});

describe('textos que pinta la tienda', () => {
  it('lo publicado manda; sin publicar, los del código', () => {
    const t = mergeTexts({ 'portada.boton': 'Ver el Market' });
    expect(t['portada.boton']).toBe('Ver el Market');
    expect(t['micro.404']).toBe(fieldOf('micro.404')!.fallback);
  });
  it('ignora claves fuera de la lista, valores que no son texto y valores que ya no cumplen las reglas', () => {
    const t = mergeTexts({ 'portada.titulo': 'x', 'micro.pago': '', 'portada.boton': 42, 'portada.entrada': '<b>no</b>' } as Record<string, unknown>);
    expect(t).not.toHaveProperty('portada.titulo');
    expect(t['micro.pago']).toBe(fieldOf('micro.pago')!.fallback);
    expect(t['portada.boton']).toBe('Ver lo que queda');
    expect(t['portada.entrada']).toBe(fieldOf('portada.entrada')!.fallback);
  });
  it('un opcional publicado vacío se queda vacío', () => {
    expect(mergeTexts({ 'grafico.intro': '' })['grafico.intro']).toBe('');
  });
  it('párrafos: separados por una línea en blanco', () => {
    expect(paragraphs('Uno\nsigue\n\nDos')).toEqual(['Uno\nsigue', 'Dos']);
    expect(paragraphs('')).toEqual([]);
  });
});

describe('estado de una sección', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const row = (key: string, o: Partial<ContentRow> = {}): ContentRow => ({
    key, published: null, draft: null, published_at: null, published_by: null, draft_at: null, draft_by: null, ...o,
  });

  it('sin filas: «Publicado» con los textos del código', () => {
    const v = sectionView(sectionOf('portada'), []);
    expect(v.state).toEqual({ label: 'Publicado', tone: 'ok' });
    expect(v.fields.find((f) => f.key === 'portada.boton')).toMatchObject({ value: 'Ver lo que queda', live: 'Ver lo que queda', draft: false });
  });

  it('con un borrador: «Borrador sin publicar» y el campo enseña el borrador y lo que hay en la web', () => {
    const v = sectionView(sectionOf('portada'), [row('portada.boton', { draft: 'Ver el Market', draft_at: '2026-12-17T10:00:00Z', draft_by: 'Tienda' })]);
    expect(v.state).toEqual({ label: 'Borrador sin publicar', tone: 'warn' });
    expect(v.drafts).toBe(1);
    expect(v.fields.find((f) => f.key === 'portada.boton')).toMatchObject({ value: 'Ver el Market', live: 'Ver lo que queda', draft: true });
  });

  it('legales: «Sin bromas»', () => {
    expect(sectionView(sectionOf('legal'), []).state).toEqual({ label: 'Sin bromas', tone: 'warn' });
  });

  it('cuándo se cambió: lo último publicado o guardado de la sección', () => {
    expect(sectionWhen(sectionOf('micro'), [row('micro.404', { published_at: '2026-12-17T09:00:00Z' })], now)).toBe('Ayer');
    expect(sectionWhen(sectionOf('micro'), [row('micro.404', { published_at: '2026-12-10T09:00:00Z', draft_at: '2026-12-16T09:00:00Z' })], now)).toBe('Hace 2 días');
    expect(sectionWhen(sectionOf('micro'), [row('portada.boton', { published_at: '2026-12-18T09:00:00Z' })], now)).toBe('Sin cambios');
    expect(sectionWhen(sectionOf('legal'), [], now)).toBe('Fuera del panel');
  });
});

describe('historial', () => {
  it('fecha y hora de Madrid', () => {
    expect(dateTimeShort('2026-12-18T08:05:00Z')).toBe('18 dic, 09:05');
    expect(dateTimeShort('2026-07-01T22:30:00Z')).toBe('2 jul, 00:30');
  });
});

describe('readSection: formulario de una sección', () => {
  it('lee solo los campos editables de la sección, limpios', () => {
    const r = readSection(fd({ 'portada.entrada': '  Hola  mundo ', 'portada.boton': 'Ver lo que queda', 'portada.eslogan': 'otro', 'micro.pago': 'x' }), sectionOf('portada'));
    expect(r).toEqual({ ok: true, data: [{ key: 'portada.entrada', value: 'Hola mundo' }, { key: 'portada.boton', value: 'Ver lo que queda' }] });
  });
  it('se salta lo que no viene en el formulario', () => {
    expect(readSection(fd({ 'portada.boton': 'Ir' }), sectionOf('portada'))).toEqual({ ok: true, data: [{ key: 'portada.boton', value: 'Ir' }] });
  });
  it('el primer campo que no vale corta, con su clave', () => {
    expect(readSection(fd({ 'micro.bolsa-vacia': 'Vacía', 'micro.pago': '  ' }), sectionOf('micro'))).toEqual({ ok: false, error: 'content_required', key: 'micro.pago' });
  });
  it('legales: nada que leer', () => {
    expect(readSection(fd({ 'legal.condiciones': 'x' }), sectionOf('legal'))).toEqual({ ok: true, data: [] });
  });
});

describe('planSave: qué se guarda del formulario (sin pisar a nadie)', () => {
  const row = (key: string, o: Partial<ContentRow> = {}): ContentRow => ({
    key, published: null, draft: null, published_at: null, published_by: null, draft_at: null, draft_by: null, ...o,
  });
  const micro = sectionOf('micro');
  const seen = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [seenName(k), v]));
  const BOLSA = 'Todavía no hay nada dentro.';
  const E404 = 'Esa página no existe o su drop todavía no se ha anunciado.';
  const PAGO = 'No hemos podido empezar el pago. Inténtalo de nuevo en un momento.';

  it('solo lo que cambió quien edita, con lo guardado ahora como «expected»', () => {
    const f = fd({ 'micro.bolsa-vacia': ' Nada por aquí. ', 'micro.404': E404, 'micro.pago': PAGO, ...seen({ 'micro.bolsa-vacia': BOLSA, 'micro.404': E404, 'micro.pago': PAGO }) });
    expect(planSave(f, micro, [])).toEqual({ ok: true, items: [{ key: 'micro.bolsa-vacia', value: 'Nada por aquí.', expected: null }] });
    const rows = [row('micro.bolsa-vacia', { published: 'Vacía.', draft: 'Muy vacía.' })];
    const g = fd({ 'micro.bolsa-vacia': 'Nada.', ...seen({ 'micro.bolsa-vacia': 'Muy vacía.' }) });
    expect(planSave(g, micro, rows)).toEqual({ ok: true, items: [{ key: 'micro.bolsa-vacia', value: 'Nada.', expected: 'Muy vacía.' }] });
  });

  it('no pisa el borrador que otra persona guardó en un campo que aquí nadie tocó', () => {
    // A abre la sección; B guarda un borrador del 404; A cambia la bolsa y guarda.
    const rows = [row('micro.404', { draft: 'Aquí no hay nada.', draft_by: 'Tienda' })];
    const f = fd({ 'micro.bolsa-vacia': 'Nada.', 'micro.404': E404, 'micro.pago': PAGO, ...seen({ 'micro.bolsa-vacia': BOLSA, 'micro.404': E404, 'micro.pago': PAGO }) });
    expect(planSave(f, micro, rows)).toEqual({ ok: true, items: [{ key: 'micro.bolsa-vacia', value: 'Nada.', expected: null }] });
  });

  it('si alguien cambió el mismo campo mientras se editaba: content_conflict con su clave', () => {
    const rows = [row('micro.404', { draft: 'Aquí no hay nada.' })];
    const f = fd({ 'micro.404': 'Perdido.', ...seen({ 'micro.404': E404 }) });
    expect(planSave(f, micro, rows)).toEqual({ ok: false, error: 'content_conflict', key: 'micro.404' });
    // Si escribió justo lo mismo que el otro, no hay nada que guardar.
    const g = fd({ 'micro.404': 'Aquí no hay nada.', ...seen({ 'micro.404': E404 }) });
    expect(planSave(g, micro, rows)).toEqual({ ok: true, items: [] });
  });

  it('lo que vio llega con saltos de línea CRLF (así envía el navegador): no cuenta como cambio', () => {
    const bio = sectionView(sectionOf('bio'), []).fields[0]!.value;
    const f = fd({ 'bio.quienes': bio.replace(/\n/g, '\r\n'), ...seen({ 'bio.quienes': bio.replace(/\n/g, '\r\n') }) });
    expect(planSave(f, sectionOf('bio'), [])).toEqual({ ok: true, items: [] });
  });

  it('sin el campo oculto: se compara con lo de ahora', () => {
    expect(planSave(fd({ 'micro.bolsa-vacia': BOLSA, 'micro.404': 'Perdido.' }), micro, []))
      .toEqual({ ok: true, items: [{ key: 'micro.404', value: 'Perdido.', expected: null }] });
  });

  it('un campo que no vale corta antes de mirar nada más', () => {
    expect(planSave(fd({ 'micro.pago': ' ', ...seen({ 'micro.pago': PAGO }) }), micro, [])).toEqual({ ok: false, error: 'content_required', key: 'micro.pago' });
  });
});

describe('cortacircuitos de la lectura de la tienda', () => {
  it('tras un fallo no se vuelve a llamar durante el tiempo indicado', () => {
    let t = 1_000;
    const b = breaker(60_000, () => t);
    expect(b.isOpen()).toBe(false);
    b.trip();
    expect(b.isOpen()).toBe(true);
    t += 59_999;
    expect(b.isOpen()).toBe(true);
    t += 1;
    expect(b.isOpen()).toBe(false);
  });
});

describe('errores de la base de Contenido → código corto para la URL', () => {
  it('todos los que lanza la migración, cada uno con su texto', async () => {
    const { readFileSync } = await import('node:fs');
    const { errorCode } = await import('@/modules/crm/errors');
    const sql = readFileSync(new URL('../../supabase/migrations/20261218100000_panel_contenido.sql', import.meta.url), 'utf8');
    const codes = [...new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]!))].filter((c) => c !== 'forbidden');
    expect(codes.sort()).toEqual(['content_conflict', 'content_html', 'content_required', 'content_too_long', 'nothing_to_publish', 'unknown_content', 'unknown_version']);
    for (const c of codes) expect(errorCode(c)).toBe(c);
    expect(Object.keys(CONTENT_ERROR_TEXT).sort()).toEqual(codes);
  });

  it('la clase de espacios de una línea es la misma en TS y en SQL', async () => {
    const { readFileSync } = await import('node:fs');
    const { SPACE_CLASS } = await import('@/modules/content/domain');
    const sql = readFileSync(new URL('../../supabase/migrations/20261218100000_panel_contenido.sql', import.meta.url), 'utf8');
    expect(sql).toContain(`regexp_replace(v, '${SPACE_CLASS}+', ' ', 'g')`);
  });
});
