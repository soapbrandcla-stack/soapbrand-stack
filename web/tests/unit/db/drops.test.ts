/*
 * Colecciones y drops contra Postgres real (PGlite con las migraciones): lista y
 * ficha con fase y KPIs, alta y fechas, archivo, lotes de llaves (solo el hash),
 * canje en el servidor con freno, permisos de compra en checkout_create, lista de
 * espera pública con prueba de consentimiento, exportación y ventas del Inicio.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { SEED } from '@/data/seed';
import { dropPhase } from '@/modules/catalog/domain';
import { KEY_ALPHABET, waitlistConsentText, type DropDetail, type DropsList } from '@/modules/drops/domain';
import { keyCodeHash, newKeyCodes } from '@/modules/drops/secure';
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
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
// Huellas que calcula el servidor con sus secretos (la base nunca ve una IP, un código ni el secreto).
const KEY_SECRET = 'k'.repeat(40);
const hm = (s: string) => createHmac('sha256', 'r'.repeat(40)).update(s).digest('hex');
const SESSION = hm('sesion|navegador-de-prueba');
const NET = hm('red|203.0.113.7');

const generate = async (user: string, drop: string, o: Record<string, unknown> = {}) => {
  const { count = 3, ...rest } = o as { count?: number };
  const codes = newKeyCodes(count);
  const r = await one<{ batch_id: string; name: string; keys: number }>(user, 'public.admin_drop_keys_generate($1::uuid, $2::jsonb)',
    [drop, JSON.stringify({ name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 2, expires_at: null, hashes: codes.map((c) => keyCodeHash(KEY_SECRET, c)), ...rest })]);
  return { ...r, codes };
};
const redeem = (code: string, drop = LOCKED, session = SESSION, net = NET) =>
  svc<{ ok: boolean; error?: string; token?: string; expires_at?: string }>('public.drop_key_redeem($1::uuid, $2, $3, $4)',
    [drop, keyCodeHash(KEY_SECRET, code), session, net]);
const buy = (variant: string, grants: string[] | null) =>
  as<{ r: { status: string } }>(db, 'service_role', 'select public.checkout_create($1::uuid, $2::jsonb, $3::jsonb, 30, $4::text[]) as r',
    [randomUUID(), JSON.stringify([{ variant_id: variant, quantity: 1 }]), JSON.stringify(CONTACT), grants]);
type Joined = { status: 'pending' | 'already' | 'ignored'; id?: string };
const join = (email: string, consent = true, drop = VISUAL, hp = '', net = NET, token = randomUUID()) =>
  svc<Joined>('public.waitlist_join($1::uuid, $2, $3, $4, $5, $6, $7)', [drop, email, consent, hp, net, hm(`email|${email.trim().toLowerCase()}`), sha(token)]);
const confirm = (token: string) => svc<{ status: string; drop?: string }>('public.waitlist_confirm($1)', [sha(token)]);
const withdraw = (id: string) => svc<string>('public.waitlist_withdraw($1::uuid)', [id]);
/** Alta confirmada (doble opt-in completo). */
const joinConfirmed = async (email: string, drop = VISUAL) => {
  const token = randomUUID();
  const j = await join(email, true, drop, '', NET, token);
  expect(j.status).toBe('pending');
  expect((await confirm(token)).status).toBe('ok');
  return j.id!;
};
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
      join public.products p on p.id = v.product_id where p.drop_id = $1 and v.active and p.active and p.status = 'published'`, [FIRST])).rows[0]!.s;
    expect(first).toMatchObject({ units_sold: 1, revenue_cents: order.lines[0]!.unit_cents, potential_cents: pot });
    expect(first.pieces).toBe(SEED.products.filter((p) => p.dropId === FIRST).length);
    expect(list.drops.find((d) => d.slug === 'visual-pack-001')).toMatchObject({ waitlist_consent: 1, waitlist_total: 2 });
    expect(list.drops.find((d) => d.slug === 'locked-drop')).toMatchObject({ keys_used: 0, keys_total: 10 });
  });

  it('piezas y «si se vende todo»: solo las publicadas (un borrador no se puede vender)', async () => {
    const before = (await one<DropsList>(owner, 'public.admin_drops()')).drops.find((d) => d.slug === 'first-signal')!;
    await db.query(`update public.products set status = 'draft' where slug = 'hoodie-ajedrez-lavanderia'`);
    const after = (await one<DropsList>(owner, 'public.admin_drops()')).drops.find((d) => d.slug === 'first-signal')!;
    expect(after.pieces).toBe(before.pieces - 1);
    expect(after.potential_cents).toBeLessThan(before.potential_cents);
    expect(after.units_available).toBeLessThan(before.units_available);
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
      [{ slug: 'nueva' }, /invalid_slug/],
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
  it('la base recibe solo las huellas HMAC que calcula el servidor; nunca un código (ni en el registro)', async () => {
    const g = await generate(shop, LOCKED, { count: 5, uses_per_key: 3, expires_at: inDays(10) });
    expect(g.keys).toBe(5);
    const keys = (await db.query<{ code_hash: string; max_uses: number; batch_id: string; expires_at: string }>(
      'select code_hash, max_uses, batch_id, expires_at from public.drop_keys where batch_id = $1', [g.batch_id])).rows;
    expect(keys.map((k) => k.code_hash).sort()).toEqual(g.codes.map((c) => keyCodeHash(KEY_SECRET, c)).sort());
    // No es el SHA-256 a secas: sin el secreto no se puede probar a ciegas.
    for (const c of g.codes) expect(keys.map((k) => k.code_hash)).not.toContain(sha(c));
    expect(keys.every((k) => k.max_uses === 3 && k.expires_at)).toBe(true);
    const everything = JSON.stringify((await db.query('select * from private.audit')).rows) + JSON.stringify((await db.query('select * from public.drop_key_batches')).rows);
    for (const c of g.codes) expect(everything).not.toContain(c);
    // Registro con antes y después.
    expect((await audit('drop_keys_generate'))[0]!.detail).toMatchObject({
      lote: { antes: null, despues: 'ST-TIKTOK' }, llaves: { antes: null, despues: 5 }, usos_por_llave: { antes: null, despues: 3 } });
  });

  it('la base ya no sabe generar códigos ni tiene el hash sin secreto', async () => {
    const fns = (await db.query<{ proname: string }>(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and proname in ('new_key_code', 'normalize_key')`)).rows;
    expect(fns).toEqual([]);
  });

  it('errores: nombre repetido, sin fase de llave, archivado, huellas mal formadas, repetidas o datos fuera de rango', async () => {
    const h = (n: number) => newKeyCodes(n).map((c) => keyCodeHash(KEY_SECRET, c));
    await generate(shop, LOCKED);
    await expect(generate(shop, LOCKED)).rejects.toThrow(/batch_taken/);
    await expect(generate(shop, FIRST, { name: 'FS-1' })).rejects.toThrow(/no_key_phase/);
    const one1 = h(1)[0]!;
    for (const o of [{ count: 0 }, { hashes: h(501) }, { uses_per_key: 0 }, { name: 'con espacios' }, { channel: '' }, { expires_at: inDays(-1) },
      { hashes: ['K7MX2QRPWZ'] }, { hashes: [one1, one1] }, { hashes: 'no' }])
      await expect(generate(shop, LOCKED, { name: 'OTRO', ...o }), JSON.stringify(o).slice(0, 80)).rejects.toThrow(/invalid_batch/);
    // Una huella que ya existe (casi imposible con 50 bits): no se crea nada y el servidor lo vuelve a intentar.
    const existing = (await db.query<{ code_hash: string }>('select code_hash from public.drop_keys limit 1')).rows[0]!.code_hash;
    await expect(generate(shop, LOCKED, { name: 'CHOQUE', hashes: [existing] })).rejects.toThrow(/key_collision/);
    expect((await db.query(`select 1 from public.drop_key_batches where name = 'CHOQUE'`)).rows).toHaveLength(0);
    await db.query(`update public.drops set archived_at = now() - interval '1 minute', opens_at = now() - interval '1 hour', key_opens_at = now() - interval '2 hours' where id = $1`, [LOCKED]);
    await expect(generate(shop, LOCKED, { name: 'TARDE' })).rejects.toThrow(/drop_archived/);
  });

  it('revocar un lote: sus llaves dejan de valer y sus permisos caducan; registro con antes y después', async () => {
    const g = await generate(shop, LOCKED);
    const ok = await redeem(g.codes[0]!);
    expect(ok.ok).toBe(true);
    await one(owner, 'public.admin_drop_key_batch_revoke($1::uuid)', [g.batch_id]);
    expect(await redeem(g.codes[1]!)).toMatchObject({ ok: false, error: 'key_expired' });
    await expect(buy(HOODIE_03, [ok.token!])).rejects.toThrow(/unavailable_variant/);
    const log = (await audit('drop_key_batch_revoke'))[0]!;
    expect(log).toMatchObject({ target: g.batch_id, user_id: owner, detail: { revoked_at: { antes: null }, permisos_vigentes: { antes: 1, despues: 0 } } });
    expect((log.detail.revoked_at as { despues: string }).despues).toBeTruthy();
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
    expect((await db.query<{ uses: number }>('select uses from public.drop_keys where code_hash = $1', [keyCodeHash(KEY_SECRET, g.codes[0]!)])).rows[0]!.uses).toBe(1);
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

  it('el permiso no dura más que su llave', async () => {
    const g = await generate(shop, LOCKED, { expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    const r = await redeem(g.codes[0]!);
    expect(Math.abs(new Date(r.expires_at!).getTime() - (Date.now() + 3_600_000))).toBeLessThan(60_000);
  });

  it('caducada, de otro drop, inexistente o fuera de la fase de llave', async () => {
    const g = await generate(shop, LOCKED, { expires_at: inDays(1) });
    expect(await redeem('AAAAAAAAAA')).toMatchObject({ ok: false, error: 'key_invalid' });
    expect(await redeem('corto')).toMatchObject({ ok: false, error: 'key_invalid' });
    expect(await redeem(g.codes[0]!, VISUAL)).toMatchObject({ ok: false, error: 'not_key_phase' });
    await db.query(`update public.drop_keys set expires_at = now() - interval '1 minute' where code_hash = $1`, [keyCodeHash(KEY_SECRET, g.codes[1]!)]);
    expect(await redeem(g.codes[1]!)).toMatchObject({ ok: false, error: 'key_expired' });
    await expect(redeem(g.codes[2]!, LOCKED, 'sin-hash')).rejects.toThrow(/invalid_session/);
    await expect(redeem(g.codes[2]!, LOCKED, SESSION, 'sin-hash')).rejects.toThrow(/invalid_session/);
    await expect(svc('public.drop_key_redeem($1::uuid, $2, $3, $4)', [LOCKED, 'K7MX2QRPWZ', SESSION, NET])).rejects.toThrow(/invalid_key/);
  });

  it('freno por sesión: 10 fallos en una hora y ni la buena entra desde esa sesión (aunque cambie de red)', async () => {
    const g = await generate(shop, LOCKED);
    for (let i = 0; i < 10; i++) expect((await redeem(`BBBBBBBBB${KEY_ALPHABET[i]}`, LOCKED, SESSION, hm(`red|10.0.0.${i}`))).error).toBe('key_invalid');
    expect(await redeem(g.codes[0]!, LOCKED, SESSION, hm('red|10.9.9.9'))).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(await redeem(g.codes[0]!, LOCKED, hm('sesion|otra'), hm('red|10.9.9.9'))).toMatchObject({ ok: true });
  });

  it('freno por red: 10 fallos en una hora desde la misma red, aunque cambie de sesión', async () => {
    const g = await generate(shop, LOCKED);
    for (let i = 0; i < 10; i++) expect((await redeem(`CCCCCCCCC${KEY_ALPHABET[i]}`, LOCKED, hm(`sesion|${i}`), NET)).error).toBe('key_invalid');
    expect(await redeem(g.codes[0]!, LOCKED, hm('sesion|nueva'), NET)).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(await redeem(g.codes[0]!, LOCKED, hm('sesion|nueva'), hm('red|198.51.100.1'))).toMatchObject({ ok: true });
  });

  it('sin tope global: tras una avalancha de fallos de 60 redes y sesiones, una sesión nueva canjea su llave', async () => {
    const g = await generate(shop, LOCKED);
    await db.query(`insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok)
      select encode(sha256(('s' || i)::bytea), 'hex'), encode(sha256(('n' || i)::bytea), 'hex'), $1, false
      from generate_series(1, 60) i, generate_series(1, 10) j`, [LOCKED]);
    expect(await redeem(g.codes[0]!, LOCKED, hm('sesion|legitima'), hm('red|192.0.2.10'))).toMatchObject({ ok: true });
  });

  it('los intentos de más de 24 h se borran al apuntar uno nuevo', async () => {
    await db.query(`insert into public.drop_key_attempts (session_hash, net_hash, drop_id, ok, at) values ($1, $2, $3, false, now() - interval '25 hours')`, [SESSION, NET, LOCKED]);
    await redeem('DDDDDDDDDD');
    const left = (await db.query<{ old: number; total: number }>(`select count(*) filter (where at < now() - interval '24 hours')::int as old, count(*)::int as total from public.drop_key_attempts`)).rows[0]!;
    expect(left).toEqual({ old: 0, total: 1 });
  });

  it('solo service_role: ni anon ni authenticated', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, `select public.drop_key_redeem($1::uuid, 'X', $2, $2)`, [LOCKED, SESSION])).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.drop_key_grant_drops(array['x'])`)).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.waitlist_join($1::uuid, 'a@x.es', true, '', $2, $2, $2)`, [VISUAL, SESSION])).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.waitlist_confirm($1)`, [SESSION])).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.waitlist_withdraw($1::uuid)`, [randomUUID()])).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `select public.drops_purge()`)).rejects.toThrow(/permission denied/);
    }
    for (const t of ['drop_key_grants', 'drop_key_batches', 'drop_key_attempts', 'waitlist_pending', 'waitlist_attempts'])
      await expect(as(db, 'anon', `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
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

describe('lista de espera pública: doble opt-in', () => {
  const pending = async () => (await db.query<{ email: string; drop_id: string; token_hash: string; expires_at: Date }>('select * from public.waitlist_pending')).rows;
  const waitlist = async () => (await db.query<{ id: string; email: string; consent: boolean; marketing_consent: boolean }>('select id, email, consent, marketing_consent from public.waitlist')).rows;

  it('apuntarse deja «pendiente de confirmar»: ni lista, ni ficha en el CRM, ni prueba de consentimiento', async () => {
    const token = randomUUID();
    const j = await join('  Ana@Correo.ES ', true, VISUAL, '', NET, token);
    expect(j.status).toBe('pending');
    expect(j.id).toMatch(/^[0-9a-f-]{36}$/);
    const p = await pending();
    expect(p).toEqual([expect.objectContaining({ email: 'ana@correo.es', drop_id: VISUAL, token_hash: sha(token) })]);
    expect(Math.abs(p[0]!.expires_at.getTime() - (Date.now() + 48 * 3_600_000))).toBeLessThan(60_000);
    expect(await waitlist()).toEqual([]);
    expect((await db.query(`select 1 from public.customers where email = 'ana@correo.es'`)).rows).toHaveLength(0);
    expect((await db.query('select 1 from public.customer_consents')).rows).toHaveLength(0);
    // Ni en las cifras ni en la exportación.
    expect((await one<DropsList>(owner, 'public.admin_drops()')).drops.find((d) => d.id === VISUAL)).toMatchObject({ waitlist_consent: 0, waitlist_total: 0 });
    expect(await one<unknown[]>(owner, 'public.admin_waitlist_export($1::uuid)', [VISUAL])).toEqual([]);
  });

  it('confirmar con el enlace: entra en la lista, crea la ficha y deja la prueba con el texto literal; el token es de un solo uso', async () => {
    const token = randomUUID();
    const { id } = await join('Ana@Correo.ES', true, VISUAL, '', NET, token);
    expect(await confirm(token)).toMatchObject({ status: 'ok', drop: 'visual-pack-001' });
    expect(await waitlist()).toEqual([{ id, email: 'ana@correo.es', consent: true, marketing_consent: false }]);
    expect(await pending()).toEqual([]);
    const c = (await db.query<{ id: string; source: string; marketing_consent: boolean }>(`select id, source, marketing_consent from public.customers where email = 'ana@correo.es'`)).rows[0]!;
    expect(c).toMatchObject({ source: 'lista de espera', marketing_consent: false });
    const proof = (await db.query<Record<string, unknown>>('select purpose, granted, source, wording, drop_id from public.customer_consents where customer_id = $1', [c.id])).rows;
    expect(proof).toEqual([expect.objectContaining({ purpose: 'avisarte de este drop', granted: true, source: 'lista de espera', drop_id: VISUAL })]);
    expect(String(proof[0]!.wording)).toContain(waitlistConsentText('VISUAL PACK 001'));
    expect(String(proof[0]!.wording)).toMatch(/confirmado/i);
    expect((await audit('waitlist_confirm'))[0]).toMatchObject({ origin: 'web', target: c.id });
    // Otra vez el mismo enlace: ya no vale.
    expect(await confirm(token)).toMatchObject({ status: 'invalid' });
    expect((await db.query('select 1 from public.customer_consents')).rows).toHaveLength(1);
  });

  it('un enlace caducado (48 h) o inventado no confirma nada', async () => {
    const token = randomUUID();
    await join('ana@correo.es', true, VISUAL, '', NET, token);
    await db.query(`update public.waitlist_pending set expires_at = now() - interval '1 second'`);
    expect(await confirm(token)).toMatchObject({ status: 'invalid' });
    expect(await confirm(randomUUID())).toMatchObject({ status: 'invalid' });
    await expect(svc('public.waitlist_confirm($1)', ['no-es-un-hash'])).resolves.toMatchObject({ status: 'invalid' });
    expect(await waitlist()).toEqual([]);
  });

  it('si el drop ya abrió, confirmar no apunta (y borra lo pendiente)', async () => {
    const token = randomUUID();
    await join('ana@correo.es', true, VISUAL, '', NET, token);
    await db.query(`update public.drops set opens_at = now() - interval '1 minute' where id = $1`, [VISUAL]);
    expect(await confirm(token)).toMatchObject({ status: 'closed', drop: 'visual-pack-001' });
    expect(await waitlist()).toEqual([]);
    expect(await pending()).toEqual([]);
  });

  it('idempotente: volver a apuntarse renueva el enlace; ya confirmado, no crea nada ni manda otro correo', async () => {
    const t1 = randomUUID(), t2 = randomUUID();
    const a = await join('ana@correo.es', true, VISUAL, '', NET, t1);
    const b = await join('ANA@correo.es', true, VISUAL, '', NET, t2);
    expect(b.id).toBe(a.id);
    expect(await pending()).toHaveLength(1);
    expect(await confirm(t1)).toMatchObject({ status: 'invalid' });
    expect(await confirm(t2)).toMatchObject({ status: 'ok' });
    expect(await join('ana@correo.es')).toEqual({ status: 'already' });
    expect(await pending()).toEqual([]);
    expect(await waitlist()).toHaveLength(1);
    expect((await db.query('select 1 from public.customer_consents')).rows).toHaveLength(1);
  });

  it('sin consentimiento, con email raro, con el drop abierto o con huellas mal formadas: no se guarda', async () => {
    await expect(join('ana@correo.es', false)).rejects.toThrow(/consent_required/);
    await expect(join('no-es-un-email')).rejects.toThrow(/invalid_email/);
    await expect(join('ana@correo.es', true, FIRST)).rejects.toThrow(/waitlist_closed/);
    await expect(join('ana@correo.es', true, NEXT)).rejects.toThrow(/waitlist_closed/);
    await expect(join('ana@correo.es', true, VISUAL, '', 'sin-hash')).rejects.toThrow(/invalid_session/);
    expect((await join('ana@correo.es', true, LOCKED)).status).toBe('pending');
    expect(await pending()).toHaveLength(1);
  });

  it('campo trampa: «ignored» y no guarda nada', async () => {
    expect(await join('bot@spam.es', true, VISUAL, 'http://spam')).toEqual({ status: 'ignored' });
    expect(await pending()).toHaveLength(0);
  });

  it('freno por red (10 por hora) y por email (5 en 24 h), sin tope global', async () => {
    for (let i = 0; i < 10; i++) expect((await join(`p${i}@x.es`)).status).toBe('pending');
    await expect(join('nuevo@correo.es')).rejects.toThrow(/rate_limited/);
    // Otra red entra aunque esta esté frenada: un bot no deja fuera a nadie más.
    expect((await join('nuevo@correo.es', true, VISUAL, '', hm('red|198.51.100.1'))).status).toBe('pending');
    // El mismo email, desde muchas redes: 5 en 24 h (nadie recibe más de 5 correos de confirmación).
    for (let i = 0; i < 4; i++) await join('victima@correo.es', true, VISUAL, '', hm(`red|10.1.0.${i}`));
    expect((await join('victima@correo.es', true, VISUAL, '', hm('red|10.1.0.9'))).status).toBe('pending');
    await expect(join('victima@correo.es', true, VISUAL, '', hm('red|10.1.0.10'))).rejects.toThrow(/rate_limited/);
  });

  it('lo pendiente de más de 48 h y los intentos de más de 24 h se borran al apuntar a alguien', async () => {
    await join('vieja@correo.es');
    await db.query(`update public.waitlist_pending set expires_at = now() - interval '1 minute'`);
    await db.query(`update public.waitlist_attempts set at = now() - interval '25 hours'`);
    await join('nueva@correo.es', true, VISUAL, '', hm('red|198.51.100.2'));
    expect((await pending()).map((p) => p.email)).toEqual(['nueva@correo.es']);
    expect((await db.query('select 1 from public.waitlist_attempts')).rows).toHaveLength(1);
  });
});

describe('baja de la lista de espera', () => {
  it('con el enlace del correo: quita la alta y apunta la retirada en el historial del CRM', async () => {
    const id = await joinConfirmed('ana@correo.es');
    expect(await withdraw(id)).toBe('ok');
    expect((await db.query('select 1 from public.waitlist')).rows).toHaveLength(0);
    const c = (await db.query<{ id: string }>(`select id from public.customers where email = 'ana@correo.es'`)).rows[0]!;
    const proof = (await db.query<Record<string, unknown>>('select purpose, granted, source, drop_id from public.customer_consents where customer_id = $1 order by at, granted', [c.id])).rows;
    expect(proof).toEqual(expect.arrayContaining([
      expect.objectContaining({ purpose: 'avisarte de este drop', granted: false, source: 'baja en el correo', drop_id: VISUAL })]));
    expect((await audit('waitlist_withdraw'))[0]).toMatchObject({ origin: 'web', target: c.id });
    // Dos veces, o un id que no existe: «ok» sin más.
    expect(await withdraw(id)).toBe('ok');
    expect(await withdraw(randomUUID())).toBe('ok');
  });

  it('desde el correo de confirmación (aún pendiente): borra lo pendiente y el enlace de confirmar deja de valer', async () => {
    const token = randomUUID();
    const { id } = await join('ana@correo.es', true, VISUAL, '', NET, token);
    expect(await withdraw(id!)).toBe('ok');
    expect((await db.query('select 1 from public.waitlist_pending')).rows).toHaveLength(0);
    expect(await confirm(token)).toMatchObject({ status: 'invalid' });
  });

  it('desde el panel (dueño y tienda): quita a alguien de una lista, con registro y retirada en el CRM', async () => {
    await joinConfirmed('ana@correo.es');
    await one(shop, 'public.admin_waitlist_remove($1::uuid, $2)', [VISUAL, ' ANA@correo.es ']);
    expect((await db.query('select 1 from public.waitlist')).rows).toHaveLength(0);
    const k = (await db.query<{ granted: boolean; source: string; author: string }>(`select granted, source, author from public.customer_consents where not granted`)).rows;
    expect(k).toEqual([{ granted: false, source: 'panel', author: shop }]);
    const log = (await audit('waitlist_remove'))[0]!;
    expect(log).toMatchObject({ user_id: shop, detail: { en_lista: { antes: true, despues: false }, drop: 'visual-pack-001' } });
    expect(JSON.stringify(log)).not.toContain('ana@correo.es');
    await expect(one(shop, 'public.admin_waitlist_remove($1::uuid, $2)', [VISUAL, 'ana@correo.es'])).rejects.toThrow(/not_in_waitlist/);
    await expect(one(shop, 'public.admin_waitlist_remove($1::uuid, $2)', [randomUUID(), 'ana@correo.es'])).rejects.toThrow(/unknown_drop/);
  });
});

describe('purga (tarea programada)', () => {
  it('borra lo pendiente caducado, intentos de más de 24 h y las listas de drops archivados hace más de 6 meses', async () => {
    await joinConfirmed('vieja@correo.es', VISUAL);
    await joinConfirmed('reciente@correo.es', LOCKED);
    await join('pendiente@correo.es', true, VISUAL, '', hm('red|198.51.100.3'));
    await db.query(`update public.waitlist_pending set expires_at = now() - interval '1 minute'`);
    await redeem('EEEEEEEEEE');
    await db.query(`update public.drop_key_attempts set at = now() - interval '25 hours'`);
    await db.query(`update public.waitlist_attempts set at = now() - interval '25 hours'`);
    // VISUAL: archivado hace 7 meses. LOCKED: archivado hace 5 meses (aún no toca).
    await db.query(`update public.drops set announce_at = now() - interval '9 months', key_opens_at = null, opens_at = now() - interval '8 months', archived_at = now() - interval '7 months' where id = $1`, [VISUAL]);
    await db.query(`update public.drops set opens_at = now() - interval '6 months', archived_at = now() - interval '5 months' where id = $1`, [LOCKED]);
    const r = await svc<Record<string, number>>('public.drops_purge()');
    expect(r).toMatchObject({ waitlist: 1, pending: 1, key_attempts: 1, waitlist_attempts: 3 });
    expect((await db.query<{ email: string }>('select email from public.waitlist')).rows.map((w) => w.email)).toEqual(['reciente@correo.es']);
    expect((await db.query('select 1 from public.waitlist_pending')).rows).toHaveLength(0);
    expect((await db.query('select 1 from public.drop_key_attempts')).rows).toHaveLength(0);
    expect((await audit('waitlist_purge'))[0]).toMatchObject({ target: VISUAL, detail: { filas: 1 } });
    expect(await svc<Record<string, number>>('public.drops_purge()')).toMatchObject({ waitlist: 0, pending: 0 });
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
    'public.admin_waitlist_remove(null::uuid, null::text)',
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
