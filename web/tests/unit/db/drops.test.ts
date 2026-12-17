/*
 * Colecciones y drops contra Postgres real (PGlite con las migraciones): lista y
 * ficha con fase y KPIs, alta y fechas, archivo, lotes de llaves (solo el hash),
 * canje en el servidor con freno, permisos de compra en checkout_create, lista de
 * espera pública con prueba de consentimiento, exportación y ventas del Inicio.
 */
import { createHash, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { SEED } from '@/data/seed';
import { dropPhase } from '@/modules/catalog/domain';
import { KEY_ALPHABET, type DropDetail, type DropsList } from '@/modules/drops/domain';
import type { SalesDays } from '@/modules/orders/sales';
import { addStaff, as, asUser, CONTACT, createOrder, freshDb, variantId } from './pg';

let db: PGlite;
let owner: string, shop: string, workshop: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Taller');
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal = 'aal2') =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const svc = async <T,>(sql: string, params: unknown[] = []) => (await as<{ r: T }>(db, 'service_role', `select ${sql} as r`, params))[0]!.r;
const audit = async (action: string) => (await db.query<{ user_id: string | null; target: string; detail: Record<string, unknown>; origin: string }>(
  'select user_id, target, detail, origin from private.audit where action = $1 order by id', [action])).rows;

const [FIRST, VISUAL, LOCKED, NEXT] = SEED.drops.map((d) => d.id) as [string, string, string, string];
const HOODIE_03 = variantId('hoodie-pompa-repeat', 'M'); // drop 03, con llave
const HOODIE_01 = variantId('hoodie-ajedrez-lavanderia', 'M'); // drop 01, abierto
const SESSION = createHash('sha256').update('ip-de-prueba').digest('hex');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const generate = (user: string, drop: string, o: Record<string, unknown> = {}) =>
  one<{ batch_id: string; name: string; codes: string[] }>(user, 'public.admin_drop_keys_generate($1::uuid, $2::jsonb)',
    [drop, JSON.stringify({ name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 2, count: 3, expires_at: null, ...o })]);
const redeem = (code: string, drop = LOCKED, session = SESSION) =>
  svc<{ ok: boolean; error?: string; token?: string; expires_at?: string }>('public.drop_key_redeem($1::uuid, $2, $3)', [drop, code, session]);
const buy = (variant: string, grants: string[] | null) =>
  as<{ r: { status: string } }>(db, 'service_role', 'select public.checkout_create($1::uuid, $2::jsonb, $3::jsonb, 30, $4::text[]) as r',
    [randomUUID(), JSON.stringify([{ variant_id: variant, quantity: 1 }]), JSON.stringify(CONTACT), grants]);
const join = (email: string, consent = true, drop = VISUAL, hp = '') =>
  svc<string>('public.waitlist_join($1::uuid, $2, $3, $4)', [drop, email, consent, hp]);
const save = (user: string, id: string | null, data: object) =>
  one<{ id: string; slug: string }>(user, 'public.admin_drop_save($1::uuid, $2::jsonb)', [id, JSON.stringify(data)]);
const DRAFT = { name: 'Sweet Temptation', number: '05', slug: 'sweet-temptation', copy: 'Dulce y caro.', draft: true,
  announce_at: null, key_opens_at: null, opens_at: null, archived_at: null };
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe('lista y ficha', () => {
  it('fase calculada en la base igual que dropPhase en TS', async () => {
    const list = await one<DropsList>(shop, 'public.admin_drops()');
    const rows = (await db.query<Record<string, unknown>>('select * from public.drops')).rows;
    for (const d of list.drops) {
      const r = rows.find((x) => x.id === d.id)!;
      const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
      const ts = dropPhase({ id: d.id, slug: d.slug, number: d.number, name: d.name, copy: d.copy, draft: r.draft as boolean,
        announceAt: iso(r.announce_at), keyOpensAt: iso(r.key_opens_at), opensAt: iso(r.opens_at), archivedAt: iso(r.archived_at) }, new Date(), d.sold_out);
      expect(d.phase, d.slug).toBe(ts);
    }
    expect(Object.fromEntries(list.drops.map((d) => [d.slug, d.phase]))).toEqual({
      'first-signal': 'abierto', 'visual-pack-001': 'anunciado', 'locked-drop': 'llave', 'next-chapter': 'borrador',
    });
  });

  it('KPIs: piezas, unidades, «si se vende todo», lista de espera con consentimiento, llaves y vendido', async () => {
    await db.query(`insert into public.waitlist (email, drop_id, consent) values ('a@x.es', $1, true), ('b@x.es', $1, false)`, [VISUAL]);
    await generate(shop, LOCKED, { count: 2, uses_per_key: 5 });
    const order = await createOrder(db, [{ variant_id: HOODIE_01, quantity: 1 }]);
    await db.query(`update public.orders set stripe_session_id = 'cs_1' where id = $1`, [order.order_id]);
    await as(db, 'service_role', `select public.checkout_confirm_paid('evt_1', 'cs_1', $1, 'pi_1')`, [order.total_cents]);
    const list = await one<DropsList>(owner, 'public.admin_drops()');
    const first = list.drops.find((d) => d.slug === 'first-signal')!;
    const pot = (await db.query<{ s: number }>(`select sum(v.price_cents * (v.stock - private.held(v.id)))::int as s from public.variants v
      join public.products p on p.id = v.product_id where p.drop_id = $1 and v.active and p.active and p.status <> 'hidden'`, [FIRST])).rows[0]!.s;
    expect(first).toMatchObject({ units_sold: 1, revenue_cents: order.lines[0]!.unit_cents, potential_cents: pot });
    expect(first.pieces).toBe(SEED.products.filter((p) => p.dropId === FIRST).length);
    expect(list.drops.find((d) => d.slug === 'visual-pack-001')).toMatchObject({ waitlist_consent: 1, waitlist_total: 2 });
    expect(list.drops.find((d) => d.slug === 'locked-drop')).toMatchObject({ keys_used: 0, keys_total: 10 });
  });

  it('ingresos netos de reembolsos', async () => {
    const order = await createOrder(db, [{ variant_id: HOODIE_01, quantity: 1 }]);
    await db.query(`update public.orders set stripe_session_id = 'cs_1' where id = $1`, [order.order_id]);
    await as(db, 'service_role', `select public.checkout_confirm_paid('evt_1', 'cs_1', $1, 'pi_1')`, [order.total_cents]);
    await db.query(`update public.orders set refunded_cents = $2 where id = $1`, [order.order_id, Math.floor(order.total_cents / 2)]);
    const first = (await one<DropsList>(owner, 'public.admin_drops()')).drops.find((d) => d.slug === 'first-signal')!;
    expect(first.revenue_cents).toBe(order.lines[0]!.unit_cents - Math.floor((Math.floor(order.total_cents / 2) * order.lines[0]!.unit_cents) / order.total_cents));
  });

  it('ficha por slug con lotes y piezas; null si no existe', async () => {
    const g = await generate(shop, LOCKED);
    const d = await one<DropDetail>(shop, 'public.admin_drop($1)', ['locked-drop']);
    expect(d.batches).toEqual([expect.objectContaining({ id: g.batch_id, name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 2, key_count: 3, used: 0, total: 6, revoked_at: null })]);
    expect(d.products.map((p) => p.slug)).toEqual(['hoodie-pompa-repeat']);
    expect(await one(shop, 'public.admin_drop($1)', ['no-existe'])).toBeNull();
  });
});

describe('alta, fechas y archivo', () => {
  it('alta en borrador, edición y registro con antes y después', async () => {
    const { id, slug } = await save(shop, null, DRAFT);
    expect(slug).toBe('sweet-temptation');
    await save(owner, id, { ...DRAFT, draft: false, announce_at: inDays(1), key_opens_at: inDays(2), opens_at: inDays(4) });
    const row = (await db.query<{ draft: boolean; number: string }>('select draft, number from public.drops where id = $1', [id])).rows[0]!;
    expect(row).toEqual({ draft: false, number: '05' });
    const [create, edit] = [await audit('drop_create'), await audit('drop_save')];
    expect(create[0]).toMatchObject({ user_id: shop, target: id });
    expect(edit[0]!.detail.draft).toEqual({ antes: true, despues: false });
  });

  it('valida el orden de las fechas en la base', async () => {
    const bad: [object, RegExp][] = [
      [{ draft: false, announce_at: inDays(3), opens_at: inDays(2) }, /dates_order/],
      [{ announce_at: inDays(1), key_opens_at: inDays(5), opens_at: inDays(4) }, /dates_order/],
      [{ opens_at: inDays(4), archived_at: inDays(4) }, /dates_order/],
      [{ announce_at: inDays(1), key_opens_at: inDays(2) }, /key_needs_open/],
      [{ key_opens_at: inDays(2), opens_at: inDays(3) }, /key_needs_announce/],
      [{ archived_at: inDays(3) }, /archive_needs_open/],
      [{ draft: false }, /publish_needs_date/],
      [{ number: 'dos' }, /invalid_number/],
      [{ number: '01' }, /number_taken/],
      [{ slug: 'first-signal' }, /slug_taken/],
      [{ name: '' }, /invalid_name/],
      [{ copy: 'x'.repeat(601) }, /text_too_long/],
      [{ opens_at: 'mañana' }, /invalid_drop/],
    ];
    for (const [o, err] of bad) await expect(save(shop, null, { ...DRAFT, ...o }), JSON.stringify(o)).rejects.toThrow(err);
  });

  it('la URL de un drop que ya se ve no cambia', async () => {
    await expect(save(shop, VISUAL, { ...DRAFT, number: '02', name: 'VISUAL PACK 001', slug: 'otra-url', draft: false,
      announce_at: inDays(-1), opens_at: inDays(10) })).rejects.toThrow(/slug_locked/);
    await expect(save(shop, randomUUID(), DRAFT)).rejects.toThrow(/unknown_drop/);
  });

  it('pasar a Archivo: solo un drop que ya abrió; queda registrado', async () => {
    await expect(one(shop, 'public.admin_drop_archive($1::uuid)', [VISUAL])).rejects.toThrow(/archive_not_open/);
    await one(owner, 'public.admin_drop_archive($1::uuid)', [FIRST]);
    const list = await one<DropsList>(owner, 'public.admin_drops()');
    expect(list.drops.find((d) => d.id === FIRST)!.phase).toBe('archivo');
    expect((await audit('drop_archive'))[0]).toMatchObject({ target: FIRST, user_id: owner });
    await one(owner, 'public.admin_drop_archive($1::uuid)', [FIRST]); // dos veces no pasa nada
    expect(await audit('drop_archive')).toHaveLength(1);
  });
});

describe('lotes de llaves', () => {
  it('genera N códigos de 10 caracteres sin ambiguos; guarda solo el hash y nunca el código en el registro', async () => {
    const g = await generate(shop, LOCKED, { count: 5, uses_per_key: 3, expires_at: inDays(10) });
    expect(g.codes).toHaveLength(5);
    expect(new Set(g.codes).size).toBe(5);
    for (const c of g.codes) expect(c).toMatch(new RegExp(`^[${KEY_ALPHABET}]{10}$`));
    const keys = (await db.query<{ code_hash: string; max_uses: number; batch_id: string; expires_at: string }>(
      'select code_hash, max_uses, batch_id, expires_at from public.drop_keys where batch_id = $1', [g.batch_id])).rows;
    expect(keys.map((k) => k.code_hash).sort()).toEqual(g.codes.map(sha).sort());
    expect(keys.every((k) => k.max_uses === 3 && k.expires_at)).toBe(true);
    const everything = JSON.stringify((await db.query('select * from private.audit')).rows) + JSON.stringify((await db.query('select * from public.drop_key_batches')).rows);
    for (const c of g.codes) expect(everything).not.toContain(c);
    expect((await audit('drop_keys_generate'))[0]!.detail).toMatchObject({ lote: 'ST-TIKTOK', llaves: 5, usos_por_llave: 3 });
  });

  it('errores: nombre repetido, sin fase de llave, archivado o datos fuera de rango', async () => {
    await generate(shop, LOCKED);
    await expect(generate(shop, LOCKED)).rejects.toThrow(/batch_taken/);
    await expect(generate(shop, FIRST, { name: 'FS-1' })).rejects.toThrow(/no_key_phase/);
    for (const o of [{ count: 0 }, { count: 501 }, { uses_per_key: 0 }, { name: 'con espacios' }, { channel: '' }, { expires_at: inDays(-1) }])
      await expect(generate(shop, LOCKED, { name: 'OTRO', ...o }), JSON.stringify(o)).rejects.toThrow(/invalid_batch/);
    await db.query(`update public.drops set archived_at = now() - interval '1 minute', opens_at = now() - interval '1 hour', key_opens_at = now() - interval '2 hours' where id = $1`, [LOCKED]);
    await expect(generate(shop, LOCKED, { name: 'TARDE' })).rejects.toThrow(/drop_archived/);
  });

  it('revocar un lote: sus llaves dejan de valer y sus permisos caducan', async () => {
    const g = await generate(shop, LOCKED);
    const ok = await redeem(g.codes[0]!);
    expect(ok.ok).toBe(true);
    await one(owner, 'public.admin_drop_key_batch_revoke($1::uuid)', [g.batch_id]);
    expect(await redeem(g.codes[1]!)).toMatchObject({ ok: false, error: 'key_expired' });
    await expect(buy(HOODIE_03, [ok.token!])).rejects.toThrow(/unavailable_variant/);
    expect((await audit('drop_key_batch_revoke'))[0]).toMatchObject({ target: g.batch_id, user_id: owner });
    await expect(one(owner, 'public.admin_drop_key_batch_revoke($1::uuid)', [randomUUID()])).rejects.toThrow(/unknown_batch/);
  });
});

describe('canje de una llave (tienda, solo el servidor)', () => {
  it('canjea: suma un uso, crea un permiso con token (guardado como hash) que caduca al abrir o en 24 h', async () => {
    const g = await generate(shop, LOCKED, { uses_per_key: 2 });
    const r = await redeem(` ${g.codes[0]!.slice(0, 5).toLowerCase()}-${g.codes[0]!.slice(5)} `);
    expect(r).toMatchObject({ ok: true });
    expect(r.token).toMatch(/^[0-9a-f]{64}$/);
    const grant = (await db.query<{ token_hash: string; expires_at: Date }>('select token_hash, expires_at from public.drop_key_grants')).rows[0]!;
    expect(grant.token_hash).toBe(sha(r.token!));
    expect(Math.abs(grant.expires_at.getTime() - (Date.now() + 86_400_000))).toBeLessThan(60_000);
    expect((await db.query<{ uses: number }>('select uses from public.drop_keys where code_hash = $1', [sha(g.codes[0]!)])).rows[0]!.uses).toBe(1);
    expect(await redeem(g.codes[0]!)).toMatchObject({ ok: true });
    expect(await redeem(g.codes[0]!)).toMatchObject({ ok: false, error: 'key_used_up' });
    const log = await audit('drop_key_redeem');
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ origin: 'web', target: LOCKED });
    expect(JSON.stringify(log)).not.toContain(g.codes[0]!);
  });

  it('si el drop abre antes de 24 h, el permiso caduca al abrir', async () => {
    await db.query(`update public.drops set opens_at = now() + interval '2 hours' where id = $1`, [LOCKED]);
    const g = await generate(shop, LOCKED);
    const r = await redeem(g.codes[0]!);
    expect(Math.abs(new Date(r.expires_at!).getTime() - (Date.now() + 7_200_000))).toBeLessThan(60_000);
  });

  it('caducada, de otro drop, inexistente o fuera de la fase de llave', async () => {
    const g = await generate(shop, LOCKED, { expires_at: inDays(1) });
    expect(await redeem('AAAAAAAAAA')).toMatchObject({ ok: false, error: 'key_invalid' });
    expect(await redeem('corto')).toMatchObject({ ok: false, error: 'key_invalid' });
    expect(await redeem(g.codes[0]!, VISUAL)).toMatchObject({ ok: false, error: 'not_key_phase' });
    await db.query(`update public.drop_keys set expires_at = now() - interval '1 minute' where code_hash = $1`, [sha(g.codes[1]!)]);
    expect(await redeem(g.codes[1]!)).toMatchObject({ ok: false, error: 'key_expired' });
    await expect(redeem(g.codes[2]!, LOCKED, 'sin-hash')).rejects.toThrow(/invalid_session/);
  });

  it('freno: 10 fallos por sesión en una hora y ni la buena entra', async () => {
    const g = await generate(shop, LOCKED);
    for (let i = 0; i < 10; i++) expect((await redeem(`BBBBBBBBB${KEY_ALPHABET[i]}`)).error).toBe('key_invalid');
    expect(await redeem(g.codes[0]!)).toMatchObject({ ok: false, error: 'rate_limited' });
    // Otra sesión sí puede.
    expect(await redeem(g.codes[0]!, LOCKED, sha('otra-ip'))).toMatchObject({ ok: true });
  });

  it('solo service_role: ni anon ni authenticated', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, `select public.drop_key_redeem($1::uuid, 'X', $2)`, [LOCKED, SESSION])).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.drop_key_grant_drops(array['x'])`)).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.waitlist_join($1::uuid, 'a@x.es', true, '')`, [VISUAL])).rejects.toThrow(/permission denied/);
    }
    await expect(as(db, 'anon', 'select * from public.drop_key_grants')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', 'select * from public.drop_key_batches')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'authenticated', 'select * from public.drop_keys')).rejects.toThrow(/permission denied/);
  });
});

describe('checkout_create con drops en fase de llave', () => {
  it('sin permiso falla, con permiso pasa, caducado o de otro drop falla', async () => {
    await expect(buy(HOODIE_03, null)).rejects.toThrow(/unavailable_variant/);
    await expect(buy(HOODIE_03, ['f'.repeat(64)])).rejects.toThrow(/unavailable_variant/);
    const g = await generate(shop, LOCKED);
    const { token } = await redeem(g.codes[0]!);
    expect((await buy(HOODIE_03, [token!]))[0]!.r.status).toBe('pending');
    await db.query(`update public.drop_key_grants set expires_at = now() - interval '1 second'`);
    await expect(buy(HOODIE_03, [token!])).rejects.toThrow(/unavailable_variant/);
    // Un permiso de otro drop no abre este.
    await db.query(`update public.drop_key_grants set expires_at = now() + interval '1 hour', drop_id = $1`, [VISUAL]);
    await expect(buy(HOODIE_03, [token!])).rejects.toThrow(/unavailable_variant/);
    expect(await svc<string[]>('public.drop_key_grant_drops($1::text[])', [[token!, 'basura']])).toEqual([]);
  });

  it('lo demás sigue igual: drop abierto sin permiso, anunciado ni con permiso, y la firma antigua de 4 argumentos', async () => {
    expect((await buy(HOODIE_01, null))[0]!.r.status).toBe('pending');
    expect((await createOrder(db, [{ variant_id: HOODIE_01, quantity: 1 }])).status).toBe('pending');
    const lamina02 = variantId('lamina-sabana-tendida', 'A3');
    await expect(buy(lamina02, null)).rejects.toThrow(/unavailable_variant/);
  });

  it('drop_key_grant_drops: los drops con permiso vigente', async () => {
    const g = await generate(shop, LOCKED);
    const { token } = await redeem(g.codes[0]!);
    expect(await svc<string[]>('public.drop_key_grant_drops($1::text[])', [[token!]])).toEqual([LOCKED]);
  });
});

describe('lista de espera pública', () => {
  it('se apunta en minúsculas, crea la ficha en el CRM y deja la prueba del consentimiento para este drop', async () => {
    expect(await join('  Ana@Correo.ES ')).toBe('ok');
    const w = (await db.query<{ email: string; consent: boolean; marketing_consent: boolean }>('select email, consent, marketing_consent from public.waitlist')).rows;
    expect(w).toEqual([{ email: 'ana@correo.es', consent: true, marketing_consent: false }]);
    const c = (await db.query<{ id: string; source: string; marketing_consent: boolean }>(`select id, source, marketing_consent from public.customers where email = 'ana@correo.es'`)).rows[0]!;
    expect(c).toMatchObject({ source: 'lista de espera', marketing_consent: false });
    const proof = (await db.query<Record<string, unknown>>('select purpose, granted, source, wording, drop_id from public.customer_consents where customer_id = $1', [c.id])).rows;
    expect(proof).toEqual([expect.objectContaining({ purpose: 'avisarte de este drop', granted: true, source: 'lista de espera', drop_id: VISUAL })]);
    expect(String(proof[0]!.wording)).toContain('VISUAL PACK 001');
    expect((await audit('waitlist_join'))[0]).toMatchObject({ origin: 'web', target: c.id });
  });

  it('idempotente: dos veces no duplica nada', async () => {
    await join('ana@correo.es');
    expect(await join('ANA@correo.es')).toBe('ok');
    expect((await db.query('select 1 from public.waitlist')).rows).toHaveLength(1);
    expect((await db.query('select 1 from public.customer_consents')).rows).toHaveLength(1);
  });

  it('sin consentimiento, con email raro o con el drop abierto: no se guarda', async () => {
    await expect(join('ana@correo.es', false)).rejects.toThrow(/consent_required/);
    await expect(join('no-es-un-email')).rejects.toThrow(/invalid_email/);
    await expect(join('ana@correo.es', true, FIRST)).rejects.toThrow(/waitlist_closed/);
    await expect(join('ana@correo.es', true, NEXT)).rejects.toThrow(/waitlist_closed/);
    expect(await join('ana@correo.es', true, LOCKED)).toBe('ok');
    expect((await db.query('select 1 from public.waitlist')).rows).toHaveLength(1);
  });

  it('campo trampa: responde «ok» y no guarda nada', async () => {
    expect(await join('bot@spam.es', true, VISUAL, 'http://spam')).toBe('ok');
    expect((await db.query('select 1 from public.waitlist')).rows).toHaveLength(0);
  });

  it('freno: 5 drops por email en 24 h y 200 altas por hora en total', async () => {
    const extra = [];
    for (let i = 0; i < 5; i++) {
      const id = randomUUID();
      extra.push(id);
      await db.query(`insert into public.drops (id, slug, number, name, draft, announce_at, opens_at) values ($1, $2, $3, 'X', false, now() - interval '1 day', now() + interval '5 days')`, [id, `extra-${i}`, `9${i}`]);
    }
    for (const id of extra) await join('ana@correo.es', true, id);
    await expect(join('ana@correo.es')).rejects.toThrow(/rate_limited/);
    await db.query(`insert into public.waitlist (email, drop_id, consent) select 'p' || g || '@x.es', $1, true from generate_series(1, 200) g`, [LOCKED]);
    await expect(join('nuevo@correo.es')).rejects.toThrow(/rate_limited/);
  });
});

describe('aviso a la lista de espera y exportar', () => {
  it('guarda el borrador del aviso con fecha prevista (no envía nada) y queda registrado', async () => {
    await one(shop, 'public.admin_drop_notice_save($1::uuid, $2, $3::timestamptz)', [LOCKED, 'Abrimos. Lo sentimos.', inDays(2)]);
    const d = await one<DropDetail>(shop, 'public.admin_drop($1)', ['locked-drop']);
    expect(d.notice).toMatchObject({ subject: 'Abrimos. Lo sentimos.' });
    expect(d.notice!.scheduled_for).toBeTruthy();
    expect((await audit('drop_notice_save'))[0]).toMatchObject({ target: LOCKED, user_id: shop });
    await expect(one(shop, 'public.admin_drop_notice_save($1::uuid, $2, null)', [LOCKED, ''])).rejects.toThrow(/invalid_notice/);
  });

  it('exporta solo quien dio consentimiento; el registro guarda cuántos, no quiénes', async () => {
    await db.query(`insert into public.waitlist (email, drop_id, consent, created_at) values ('si@x.es', $1, true, now() - interval '1 day'), ('no@x.es', $1, false, now())`, [VISUAL]);
    const rows = await one<{ email: string; created_at: string }[]>(owner, 'public.admin_waitlist_export($1::uuid)', [VISUAL]);
    expect(rows.map((r) => r.email)).toEqual(['si@x.es']);
    const log = await audit('waitlist_export');
    expect(log[0]).toMatchObject({ target: VISUAL, user_id: owner, detail: { filas: 1 } });
    expect(JSON.stringify(log)).not.toContain('si@x.es');
  });
});

describe('ventas del Inicio', () => {
  it('por día de Madrid: cobrado neto de reembolsos y customs cobrados', async () => {
    const order = await createOrder(db, [{ variant_id: HOODIE_01, quantity: 1 }]);
    await db.query(`update public.orders set stripe_session_id = 'cs_1' where id = $1`, [order.order_id]);
    await as(db, 'service_role', `select public.checkout_confirm_paid('evt_1', 'cs_1', $1, 'pi_1')`, [order.total_cents]);
    await db.query(`update public.orders set refunded_cents = 1000 where id = $1`, [order.order_id]);
    await createOrder(db, [{ variant_id: HOODIE_01, quantity: 1 }]); // pendiente: no cuenta
    const s = await one<SalesDays>(shop, 'public.admin_home_sales()');
    const today = s.days.find((d) => d.d === s.today)!;
    expect(today).toMatchObject({ shop_cents: order.total_cents - 1000, orders: 1, customs_cents: 0 });
    await expect(one(workshop, 'public.admin_home_sales()')).rejects.toThrow(/forbidden/);
  });
});

describe('permisos de cada función nueva', () => {
  const calls = [
    'public.admin_drops()', 'public.admin_drop(null::text)', 'public.admin_drop_save(null::uuid, null::jsonb)', 'public.admin_drop_archive(null::uuid)',
    'public.admin_drop_keys_generate(null::uuid, null::jsonb)', 'public.admin_drop_key_batch_revoke(null::uuid)',
    'public.admin_drop_notice_save(null::uuid, null::text, null::timestamptz)', 'public.admin_waitlist_export(null::uuid)', 'public.admin_home_sales()',
  ];
  it('taller, dueño sin segundo factor y sin sesión: forbidden', async () => {
    for (const c of calls) {
      await expect(asUser(db, workshop, `select ${c}`), c).rejects.toThrow(/forbidden/);
      await expect(asUser(db, owner, `select ${c}`, [], 'aal1'), c).rejects.toThrow(/forbidden/);
      await expect(asUser(db, null, `select ${c}`), c).rejects.toThrow(/forbidden/);
      await expect(as(db, 'anon', `select ${c}`), c).rejects.toThrow(/permission denied/);
    }
  });
});
