/*
 * Contenido web (13) contra Postgres real (PGlite con las migraciones): lista
 * cerrada de claves con las mismas reglas que en TS, borrador por campo,
 * publicación por sección, historial y «volver a esta versión» desde
 * private.audit, lectura pública de lo publicado (sin datos personales) y
 * permisos: dueño y tienda con segundo factor; taller, anónimo, aal1 e inactivo, no.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { CONTENT_FIELDS, EDITABLE_KEYS, cleanText, fieldOf, type ContentRow, type HistoryEntry } from '@/modules/content/domain';
import { SPACE_CORPUS } from '../content-spaces';
import { addStaff, as, asUser, freshDb } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string, inactive: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Marta');
  inactive = await addStaff(db, 'tienda', 'Antigua');
  await db.query('update public.staff set active = false where user_id = $1', [inactive]);
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal?: string) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const save = (user: string | null, key: string, value: string, aal?: string) =>
  one<ContentRow>(user, 'public.admin_content_save($1, $2)', [key, value], aal);
type Item = { key: string; value: string; expected?: string | null };
const saveSection = (user: string | null, section: string, items: Item[], publishToo = false, aal?: string) =>
  one<{ saved: number; published: number }>(user, 'public.admin_content_save_section($1, $2::jsonb, $3)', [section, JSON.stringify(items), publishToo], aal);
const publish = (user: string | null, section: string, aal?: string) => one<number>(user, 'public.admin_content_publish($1)', [section], aal);
const rows = (user: string = owner) => one<ContentRow[]>(user, 'public.admin_content()');
const history = (section: string, user: string = owner) => one<HistoryEntry[]>(user, 'public.admin_content_history($1)', [section]);
const published = async () => (await as<{ r: Record<string, string> }>(db, 'anon', 'select public.site_texts_published() as r'))[0]!.r;
const audit = async (action: string) => (await db.query<{ id: number; user_id: string | null; origin: string; target: string | null; detail: Record<string, unknown> }>(
  'select id, user_id, origin, target, detail from private.audit where action = $1 order by id', [action])).rows;

describe('reglas: las mismas que en TS', () => {
  it('lista cerrada de claves con su sección, límite, obligatorio y párrafos', async () => {
    const spec = (await db.query<{ key: string; section: string; max_len: number; required: boolean; multiline: boolean }>(
      'select key, section, max_len, required, multiline from private.content_spec() order by ord')).rows;
    expect(spec.map((s) => s.key)).toEqual(EDITABLE_KEYS);
    for (const s of spec) {
      const f = fieldOf(s.key)!;
      expect({ section: s.section, max: s.max_len, required: s.required, multiline: s.multiline }, s.key)
        .toEqual({ section: s.key.split('.')[0], max: f.max, required: f.required, multiline: f.multiline });
    }
  });

  it('claves fuera de la lista (también el neón y los legales) se rechazan', async () => {
    for (const key of ['portada.titulo', 'portada.eslogan', 'legal.condiciones', '', 'micro']) {
      await expect(save(shop, key, 'Hola'), key).rejects.toThrow(/unknown_content/);
    }
  });

  it('HTML, entidades y caracteres de control se rechazan; signos sueltos no', async () => {
    for (const bad of ['<b>Hola</b>', 'a</p>', '<!-- x -->', 'Ver &amp; comprar', 'x&#60;y', 'Hola\u0007']) {
      await expect(save(shop, 'portada.entrada', bad), bad).rejects.toThrow(/content_html/);
    }
    expect((await save(shop, 'portada.entrada', 'Precio < 100 € & envío > 0, <3')).draft).toBe('Precio < 100 € & envío > 0, <3');
  });

  it('límite de caracteres (140 en «Texto de entrada», contando letras)', async () => {
    expect((await save(shop, 'portada.entrada', 'ñ'.repeat(140))).draft).toHaveLength(140);
    await expect(save(shop, 'portada.entrada', 'ñ'.repeat(141))).rejects.toThrow(/content_too_long/);
    await expect(save(shop, 'micro.pago', 'x'.repeat(241))).rejects.toThrow(/content_too_long/);
  });

  it('obligatorios no vacíos (el error de pago, sobre todo); opcionales sí', async () => {
    await expect(save(shop, 'micro.pago', '   ')).rejects.toThrow(/content_required/);
    await expect(save(shop, 'portada.boton', '')).rejects.toThrow(/content_required/);
    expect((await save(shop, 'grafico.intro', '  ')).draft).toBe('');
  });

  it('recorta espacios como en TS: una línea o párrafos', async () => {
    expect((await save(shop, 'portada.boton', '  Ver   el\n Market ')).draft).toBe('Ver el Market');
    expect((await save(shop, 'bio.quienes', '  Uno  dos \r\n\r\n\r\n  Tres\t cuatro \n')).draft).toBe('Uno dos\n\nTres cuatro');
  });

  it('espacios Unicode: el mismo corpus da lo mismo en SQL que en TS', async () => {
    for (const [key, raw, out] of SPACE_CORPUS) {
      const multiline = fieldOf(key)!.multiline;
      const r = (await db.query<{ r: string }>('select private.content_clean($1, $2) as r', [raw, multiline])).rows[0]!.r;
      expect(r, JSON.stringify(raw)).toBe(out);
      expect(r, JSON.stringify(raw)).toBe(cleanText(key, raw));
    }
    // Un espacio duro por RPC directa queda limpio, y la tienda lo da por bueno.
    expect((await save(shop, 'portada.boton', '\u00a0Ver\u00a0el\u3000Market\ufeff')).draft).toBe('Ver el Market');
  });

  it('un texto nulo no es un texto', async () => {
    await expect(one(shop, 'public.admin_content_save($1, null)', ['portada.boton'])).rejects.toThrow(/content_required|invalid/);
  });
});

describe('borrador, publicación e historial', () => {
  it('guardar crea un borrador por campo, con quién y cuándo, y deja rastro antes/después', async () => {
    const r = await save(shop, 'portada.boton', 'Ver el Market');
    expect(r).toMatchObject({ key: 'portada.boton', draft: 'Ver el Market', published: null, draft_by: 'Tienda' });
    expect(r.draft_at).toBeTruthy();
    expect(await published()).toEqual({});
    const a = await audit('content_draft');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ user_id: shop, origin: 'panel' });
    expect(a[0]!.target).toMatch(/^[0-9a-f-]{36}$/);
    expect(a[0]!.detail).toEqual({ clave: 'portada.boton', antes: null, despues: 'Ver el Market' });
    // Lo mismo otra vez: nada nuevo en el registro.
    await save(shop, 'portada.boton', 'Ver el Market');
    expect(await audit('content_draft')).toHaveLength(1);
  });

  it('el registro guarda textos largos enteros (no solo «cambiado»)', async () => {
    const long = 'Texto largo de biografía. '.repeat(20).trim();
    await save(owner, 'bio.quienes', long);
    expect((await audit('content_draft'))[0]!.detail.despues).toBe(long);
  });

  it('publicar publica todos los borradores de la sección y solo de esa sección', async () => {
    await save(shop, 'portada.boton', 'Ver el Market');
    await save(shop, 'portada.entrada', 'Una línea bajo el neón.');
    await save(shop, 'micro.404', 'Aquí no hay nada.');
    expect(await publish(owner, 'portada')).toBe(2);
    expect(await published()).toEqual({ 'portada.boton': 'Ver el Market', 'portada.entrada': 'Una línea bajo el neón.' });
    const list = await rows();
    expect(list.find((x) => x.key === 'portada.boton')).toMatchObject({ published: 'Ver el Market', draft: null, published_by: 'Albert', draft_at: null });
    expect(list.find((x) => x.key === 'micro.404')).toMatchObject({ published: null, draft: 'Aquí no hay nada.' });
    const a = await audit('content_publish');
    expect(a.map((x) => x.detail)).toEqual([
      { clave: 'portada.boton', antes: null, despues: 'Ver el Market' },
      { clave: 'portada.entrada', antes: null, despues: 'Una línea bajo el neón.' },
    ].sort((x, y) => x.clave.localeCompare(y.clave)));
    expect(a.every((x) => x.user_id === owner)).toBe(true);
    // Sin borradores: nada que publicar.
    await expect(publish(owner, 'portada')).rejects.toThrow(/nothing_to_publish/);
  });

  it('volver al texto publicado quita el borrador', async () => {
    await save(shop, 'portada.boton', 'Ver el Market');
    await publish(shop, 'portada');
    await save(shop, 'portada.boton', 'Otra cosa');
    expect((await save(shop, 'portada.boton', 'Ver el Market')).draft).toBeNull();
  });

  it('publicar una sección que no existe o los legales: no', async () => {
    for (const s of ['legal', 'nada', '']) await expect(publish(owner, s), s).rejects.toThrow(/unknown_content/);
  });

  it('historial: quién, cuándo, antes y después, solo de esa sección y lo último primero', async () => {
    await save(shop, 'portada.boton', 'Ver el Market');
    await publish(owner, 'portada');
    await save(owner, 'portada.boton', 'Ver lo poco que queda');
    await save(owner, 'micro.404', 'Aquí no hay nada.');
    const h = await history('portada', shop);
    expect(h.map((x) => [x.action, x.who, x.key, x.before, x.after])).toEqual([
      ['content_draft', 'Albert', 'portada.boton', 'Ver el Market', 'Ver lo poco que queda'],
      ['content_publish', 'Albert', 'portada.boton', null, 'Ver el Market'],
      ['content_draft', 'Tienda', 'portada.boton', null, 'Ver el Market'],
    ]);
    expect(h[0]!.at).toBeTruthy();
    expect(await history('legal')).toEqual([]);
    await expect(history('nada')).rejects.toThrow(/unknown_content/);
  });

  it('volver a esta versión crea un borrador con aquel texto y queda en el registro', async () => {
    await save(shop, 'portada.boton', 'Ver el Market');
    await publish(owner, 'portada');
    await save(shop, 'portada.boton', 'Ver lo poco que queda');
    await publish(owner, 'portada');
    const first = (await audit('content_publish'))[0]!;
    const r = await one<ContentRow>(shop, 'public.admin_content_revert($1::bigint)', [first.id]);
    expect(r).toMatchObject({ key: 'portada.boton', published: 'Ver lo poco que queda', draft: 'Ver el Market' });
    const a = (await audit('content_revert'))[0]!;
    expect(a).toMatchObject({ user_id: shop, target: first.target });
    expect(a.detail).toEqual({ clave: 'portada.boton', antes: 'Ver lo poco que queda', despues: 'Ver el Market', version: first.id });
    // Sigue siendo un borrador: la web no cambia hasta publicar.
    expect((await published())['portada.boton']).toBe('Ver lo poco que queda');
  });

  it('volver a una versión que no es de contenido (u otra que no existe): no', async () => {
    await one(owner, 'public.admin_expense_save($1::uuid, $2::jsonb)', [null, JSON.stringify({ spent_on: '2026-12-01', concept: 'Luz', category: 'estudio', total_cents: 100, vat_cents: 0 })]);
    const other = (await audit('expense_create'))[0]!;
    await expect(one(shop, 'public.admin_content_revert($1::bigint)', [other.id])).rejects.toThrow(/unknown_version/);
    await expect(one(shop, 'public.admin_content_revert($1::bigint)', [999999])).rejects.toThrow(/unknown_version/);
  });
});

describe('formulario de una sección: guardar (todo o nada) y «Publicar cambios»', () => {
  it('guarda los campos cambiados como borradores, cada uno con su rastro', async () => {
    expect(await saveSection(shop, 'micro', [{ key: 'micro.404', value: ' Aquí  no hay nada. ', expected: null }, { key: 'micro.bolsa-vacia', value: 'Nada.', expected: null }]))
      .toEqual({ saved: 2, published: 0 });
    expect((await rows()).map((r) => [r.key, r.draft, r.published])).toEqual([['micro.404', 'Aquí no hay nada.', null], ['micro.bolsa-vacia', 'Nada.', null]]);
    expect((await audit('content_draft')).map((a) => a.detail.clave)).toEqual(['micro.404', 'micro.bolsa-vacia']);
    expect(await published()).toEqual({});
  });

  it('todo o nada: si un campo no vale, no se guarda ninguno ni queda rastro', async () => {
    await expect(saveSection(shop, 'micro', [{ key: 'micro.404', value: 'Bien.' }, { key: 'micro.pago', value: '  ' }])).rejects.toThrow(/content_required/);
    await expect(saveSection(shop, 'micro', [{ key: 'micro.404', value: 'Bien.' }, { key: 'micro.bolsa-vacia', value: '<b>x</b>' }])).rejects.toThrow(/content_html/);
    expect(await rows()).toEqual([]);
    expect(await audit('content_draft')).toEqual([]);
  });

  it('«Publicar cambios»: guarda lo escrito y publica la sección en la misma transacción', async () => {
    await save(shop, 'micro.404', 'Borrador de antes.');
    expect(await saveSection(owner, 'micro', [{ key: 'micro.bolsa-vacia', value: 'Nada.', expected: null }], true)).toEqual({ saved: 1, published: 2 });
    expect(await published()).toEqual({ 'micro.404': 'Borrador de antes.', 'micro.bolsa-vacia': 'Nada.' });
    expect((await rows()).every((r) => r.draft === null)).toBe(true);
    expect((await audit('content_publish')).map((a) => a.detail.clave)).toEqual(['micro.404', 'micro.bolsa-vacia']);
    // Sin nada escrito ni borradores: nada que publicar (y nada cambia).
    await expect(saveSection(owner, 'micro', [], true)).rejects.toThrow(/nothing_to_publish/);
    // Si lo escrito es lo que ya está en la web: se guarda (sin borrador) y no hay nada que publicar, sin error.
    await save(shop, 'micro.404', 'Otro borrador.');
    expect(await saveSection(owner, 'micro', [{ key: 'micro.404', value: 'Borrador de antes.', expected: 'Otro borrador.' }], true)).toEqual({ saved: 1, published: 0 });
    expect((await rows()).find((r) => r.key === 'micro.404')).toMatchObject({ draft: null, published: 'Borrador de antes.' });
  });

  it('publicar desde el formulario solo toca su sección', async () => {
    await save(shop, 'portada.boton', 'Ver el Market');
    await saveSection(owner, 'micro', [{ key: 'micro.404', value: 'Aquí no hay nada.' }], true);
    expect(await published()).toEqual({ 'micro.404': 'Aquí no hay nada.' });
    expect((await rows()).find((r) => r.key === 'portada.boton')).toMatchObject({ draft: 'Ver el Market', published: null });
  });

  it('si alguien cambió el campo mientras se editaba (expected ya no coincide): content_conflict y no se guarda nada', async () => {
    // A abrió la sección sin nada guardado; B guarda el 404; A guarda la bolsa y el 404.
    await save(shop, 'micro.404', 'Lo de B.');
    await expect(saveSection(owner, 'micro', [{ key: 'micro.bolsa-vacia', value: 'Nada.', expected: null }, { key: 'micro.404', value: 'Lo de A.', expected: null }], true))
      .rejects.toThrow(/content_conflict/);
    expect((await rows()).map((r) => [r.key, r.draft, r.published])).toEqual([['micro.404', 'Lo de B.', null]]);
    expect(await audit('content_draft')).toHaveLength(1);
    expect(await audit('content_publish')).toEqual([]);
    // Con lo que hay ahora como «expected», sí.
    expect(await saveSection(owner, 'micro', [{ key: 'micro.404', value: 'Lo de A.', expected: 'Lo de B.' }])).toEqual({ saved: 1, published: 0 });
    // Lo publicado también cuenta como lo que había.
    await publish(owner, 'micro');
    await expect(saveSection(shop, 'micro', [{ key: 'micro.404', value: 'Otra.', expected: 'Lo de B.' }])).rejects.toThrow(/content_conflict/);
    expect(await saveSection(shop, 'micro', [{ key: 'micro.404', value: 'Otra.', expected: 'Lo de A.' }])).toEqual({ saved: 1, published: 0 });
  });

  it('claves de otra sección, repetidas, del neón o sin texto: no', async () => {
    const bad: [string, unknown][] = [
      ['micro', [{ key: 'portada.boton', value: 'Ir' }]],
      ['micro', [{ key: 'micro.404', value: 'a' }, { key: 'micro.404', value: 'b' }]],
      ['portada', [{ key: 'portada.eslogan', value: 'Otro' }]],
      ['micro', [{ key: 'micro.404' }]],
      ['micro', [{ key: 'micro.404', value: 3 }]],
      ['micro', ['micro.404']],
      ['legal', []],
      ['nada', []],
    ];
    for (const [section, items] of bad) {
      await expect(one(owner, 'public.admin_content_save_section($1, $2::jsonb, false)', [section, JSON.stringify(items)]), JSON.stringify(items)).rejects.toThrow(/unknown_content/);
    }
    await expect(one(owner, 'public.admin_content_save_section($1, $2::jsonb, false)', ['micro', '{}'])).rejects.toThrow(/unknown_content/);
    expect(await rows()).toEqual([]);
  });
});

describe('lectura de la tienda', () => {
  it('site_texts_published: solo clave → texto publicado, sin quién ni ids', async () => {
    await save(shop, 'micro.404', 'Aquí no hay nada.');
    await publish(shop, 'micro');
    await save(shop, 'micro.404', 'Borrador que no sale');
    const r = await published();
    expect(r).toEqual({ 'micro.404': 'Aquí no hay nada.' });
    expect(JSON.stringify(r)).not.toMatch(new RegExp(`${shop}|Tienda`));
    // Solo anon: ni la sesión del panel ni la clave de servicio la necesitan.
    for (const role of ['authenticated', 'service_role']) {
      await expect(as(db, role, 'select public.site_texts_published() as r'), role).rejects.toThrow(/permission denied/);
    }
  });

  it('el historial tiene su índice en el registro (que es de todos los módulos)', async () => {
    const r = (await db.query<{ def: string }>(`select indexdef as def from pg_indexes where schemaname = 'private' and indexname = 'audit_content_idx'`)).rows;
    expect(r[0]?.def).toMatch(/detail ->> 'clave'.*id DESC.*content_draft/);
  });

  it('la tabla no se lee ni se escribe directamente (RLS y sin permisos)', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, 'select * from public.site_texts'), role).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `insert into public.site_texts (key, published) values ('micro.404', 'x')`), role).rejects.toThrow(/permission denied/);
    }
    await expect(asUser(db, owner, 'select * from public.site_texts')).rejects.toThrow(/permission denied/);
  });

  it('la tabla no admite claves fuera de la lista ni aunque se escriba con privilegios', async () => {
    await expect(db.query(`insert into public.site_texts (key, published) values ('portada.titulo', 'x')`)).rejects.toThrow(/check/);
  });
});

describe('permisos', () => {
  const WRITES: [string, string, () => unknown[]][] = [
    ['admin_content_save', 'public.admin_content_save($1, $2)', () => ['portada.boton', 'Ver el Market']],
    ['admin_content_save_section', 'public.admin_content_save_section($1, $2::jsonb, true)', () => ['micro', JSON.stringify([{ key: 'micro.404', value: 'Otro' }])]],
    ['admin_content_publish', 'public.admin_content_publish($1)', () => ['portada']],
    ['admin_content_revert', 'public.admin_content_revert($1::bigint)', () => [1]],
  ];
  const READS: [string, string, () => unknown[]][] = [
    ['admin_content', 'public.admin_content()', () => []],
    ['admin_content_history', 'public.admin_content_history($1)', () => ['portada']],
  ];

  it('dueño y tienda leen y escriben', async () => {
    for (const who of [owner, shop]) {
      expect(await rows(who)).toEqual(expect.any(Array));
      expect((await save(who, 'portada.boton', `Ver ${who === owner ? 'A' : 'B'}`)).draft).toBeTruthy();
    }
    expect(await publish(shop, 'portada')).toBe(1);
  });

  const personas: [string, () => string | null, string][] = [
    ['taller con segundo factor', () => workshop, 'aal2'],
    ['dueño sin segundo factor (aal1)', () => owner, 'aal1'],
    ['tienda sin segundo factor (aal1)', () => shop, 'aal1'],
    ['staff inactivo', () => inactive, 'aal2'],
    ['sesión sin usuario', () => null, 'aal2'],
    ['usuario que no es del equipo', () => randomUUID(), 'aal2'],
  ];
  for (const [who, user, aal] of personas) {
    it(`${who}: cada función de contenido falla con forbidden y no cambia nada`, async () => {
      await save(shop, 'micro.404', 'Borrador');
      for (const [name, call, args] of [...WRITES, ...READS]) {
        await expect(asUser(db, user(), `select ${call}`, args(), aal), name).rejects.toThrow(/forbidden/);
      }
      expect((await rows()).find((x) => x.key === 'micro.404')).toMatchObject({ draft: 'Borrador', published: null });
      expect(await audit('content_publish')).toEqual([]);
    });
  }

  it('anónimo (sin sesión): ni siquiera puede ejecutarlas', async () => {
    for (const [name, call, args] of [...WRITES, ...READS]) {
      await expect(as(db, 'anon', `select ${call}`, args()), name).rejects.toThrow(/permission denied/);
    }
  });

  it('todas las claves editables se pueden guardar con su texto de siempre', async () => {
    for (const f of CONTENT_FIELDS.filter((x) => !x.readOnly)) {
      expect((await save(owner, f.key, f.fallback)).draft, f.key).toBe(f.fallback);
    }
  });
});
