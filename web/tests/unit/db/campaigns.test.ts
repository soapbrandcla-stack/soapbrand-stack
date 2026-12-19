/*
 * Correos a segmentos (20261219110000_panel_campanas.sql): borradores y recuento
 * de destinatarios. Solo cuenta quien tiene el consentimiento vigente y no está
 * suprimido (RGPD); mismas reglas de segmento que TS (paridad). Nada se envía.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addStaff, as, asUser, CONTACT, createOrder, freshDb, variantId } from './pg';
import { audienceOf, type Audience } from '@/modules/crm/campaign';
import { SEGMENTS, type CustomerFacts } from '@/modules/crm/domain';

let db: PGlite;
const ids: Record<string, string> = {};
const one = async <T,>(user: string, sql: string, params: unknown[] = [], aal = 'aal2') => (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const audience = (seg: string, user = ids.shop!) => one<Audience>(user, 'public.admin_campaign_audience($1)', [seg]);
const customerOf = async (email: string) => (await db.query<{ id: string }>('select id from public.customers where email = $1', [email])).rows[0]!.id;

async function paidOrder(email: string, daysAgo = 0) {
  const o = await createOrder(db, [{ variant_id: variantId('tela-toalla-rizo', 'Rizo algodón'), quantity: 1 }], { contact: { ...CONTACT, email } });
  await db.query(`update public.orders set status = 'paid', created_at = now() - make_interval(days => $2) where id = $1`, [o.order_id, daysAgo]);
}
const grant = async (email: string) => db.query(`select private.set_consent($1::uuid, true, 'lista de espera', 'Casilla explícita (prueba).', 'web')`, [await customerOf(email)]);

beforeAll(async () => {
  db = await freshDb();
  ids.owner = await addStaff(db, 'dueno', 'Albert');
  ids.shop = await addStaff(db, 'tienda', 'Tienda');
  ids.workshop = await addStaff(db, 'taller', 'Taller');
  ids.inactive = await addStaff(db, 'tienda', 'Antigua');
  await db.query('update public.staff set active = false where user_id = $1', [ids.inactive]);

  // Repiten: ana (con permiso), bea (sin), carla (lo retira), dani (lo tenía y se borran sus datos).
  for (const p of ['ana', 'bea', 'carla', 'dani']) { await paidOrder(`${p}@correo.es`); await paidOrder(`${p}@correo.es`); }
  for (const p of ['ana', 'carla', 'dani']) await grant(`${p}@correo.es`);
  await one(ids.shop!, 'public.admin_crm_customer_consent_withdraw($1::uuid, $2)', [await customerOf('carla@correo.es'), 'correo']);
  await one(ids.owner!, 'public.admin_crm_customer_forget($1::uuid)', [await customerOf('dani@correo.es')]);
  // VIP por etiqueta (eva, con permiso), solo lista de espera (fede, con permiso), customs (gema, sin), dormido (hugo, con permiso).
  await one(ids.shop!, 'public.admin_crm_customer_save(null, $1::jsonb)', [JSON.stringify({ email: 'eva@correo.es', name: 'Eva', tags: ['vip'] })]);
  await grant('eva@correo.es');
  const drop = (await db.query<{ id: string }>('select id from public.drops limit 1')).rows[0]!.id;
  await db.query(`insert into public.waitlist (email, drop_id, consent, marketing_consent) values ('fede@correo.es', $1, true, true)`, [drop]);
  await one(ids.shop!, 'public.admin_crm_custom_create($1::jsonb)', [JSON.stringify({ email: 'gema@correo.es', title: 'Chaqueta' })]);
  await paidOrder('hugo@correo.es', 200);
  await grant('hugo@correo.es');
}, 90_000);

describe('a quién llegaría (admin_campaign_audience)', () => {
  it('excluye a quien no dio permiso, a quien lo retiró y a los suprimidos; muestra como mucho 5, enmascarados', async () => {
    expect(await audience('rep')).toEqual({ total: 3, consent: 1, excluded: 2, sample: ['a•••@correo.es'] });
    expect(await audience('vip')).toEqual({ total: 1, consent: 1, excluded: 0, sample: ['e•••@correo.es'] });
    expect(await audience('wait')).toEqual({ total: 1, consent: 1, excluded: 0, sample: ['f•••@correo.es'] });
    expect(await audience('cus')).toEqual({ total: 1, consent: 0, excluded: 1, sample: [] });
    expect(await audience('sleep')).toEqual({ total: 1, consent: 1, excluded: 0, sample: ['h•••@correo.es'] });
    const all = await audience('all');
    expect(all).toMatchObject({ total: 7, consent: 4, excluded: 3 });
    expect(all.sample).toEqual(['a•••@correo.es', 'e•••@correo.es', 'f•••@correo.es', 'h•••@correo.es']);
    expect(JSON.stringify(all)).not.toMatch(/[a-z]{2,}@correo/);
  });

  it('el recuento de la base y el del panel (TS) dicen lo mismo en cada segmento', async () => {
    const facts = await one<CustomerFacts[]>(ids.shop!, 'public.admin_crm_customers()');
    const now = new Date();
    for (const s of SEGMENTS) {
      expect(await audience(s.key), s.key).toEqual(audienceOf(facts, s.key, now));
    }
  });

  it('paridad también con muchos: más de 5 con permiso, VIP por gasto y mayúsculas en la etiqueta', async () => {
    const extra = await freshDb();
    const shop = await addStaff(extra, 'tienda', 'Tienda');
    for (let i = 0; i < 9; i++) {
      await extra.query(`insert into public.customers (email, name, tags, marketing_consent, consent_at) values ($1, 'X', $2, $3, now())`,
        [`p${i}@ejemplo.es`, i % 3 === 0 ? '{ViP}' : '{}', i % 4 !== 0]);
    }
    await extra.query(`insert into public.customers (email, anonymized_at, marketing_consent) values ('borrado-x@anonimo.invalid', now(), true)`);
    const run = async <T,>(sql: string, params: unknown[] = []) => (await asUser<{ r: T }>(extra, shop, `select ${sql} as r`, params))[0]!.r;
    const facts = await run<CustomerFacts[]>('public.admin_crm_customers()');
    for (const s of SEGMENTS) {
      const sql = await run<Audience>('public.admin_campaign_audience($1)', [s.key]);
      expect(sql, s.key).toEqual(audienceOf(facts, s.key, new Date()));
    }
    expect((await run<Audience>('public.admin_campaign_audience($1)', ['all'])).sample).toHaveLength(5);
    await extra.close();
  });

  it('un segmento que no existe: error claro', async () => {
    await expect(audience('nadie')).rejects.toThrow(/campaign_segment/);
  });
});

describe('borradores (admin_campaign_save / admin_campaigns / admin_campaign / admin_campaign_delete)', () => {
  const data = { segment: 'rep', subject: '  Vuelve la   camiseta ', body: 'Hola.\r\n\r\n\r\nVuelve en L.\n' };

  it('guarda asunto, cuerpo limpio, segmento, quién, cuándo y el recuento del momento; sin correos', async () => {
    const id = await one<string>(ids.shop!, 'public.admin_campaign_save(null, $1::jsonb)', [JSON.stringify(data)]);
    const d = await one<Record<string, unknown>>(ids.owner!, 'public.admin_campaign($1::uuid)', [id]);
    expect(d).toMatchObject({ id, segment: 'rep', subject: 'Vuelve la camiseta', body: 'Hola.\n\nVuelve en L.', audience_total: 3, audience_consent: 1, created_by: 'Tienda', updated_by: 'Tienda' });
    expect(d.created_at).toBeTruthy();
    const list = await one<Record<string, unknown>[]>(ids.owner!, 'public.admin_campaigns()');
    expect(list.map((x) => x.id)).toContain(id);
    expect(list[0]).not.toHaveProperty('body');
    // La tabla solo guarda recuentos: ningún correo.
    const row = (await db.query<Record<string, unknown>>('select * from public.campaign_drafts where id = $1', [id])).rows[0]!;
    expect(JSON.stringify(row)).not.toContain('@');
  });

  it('editar recalcula el recuento y deja el antes y el después en el registro', async () => {
    const id = await one<string>(ids.shop!, 'public.admin_campaign_save(null, $1::jsonb)', [JSON.stringify(data)]);
    const created = (await db.query<{ user_id: string; detail: Record<string, unknown> }>(`select user_id, detail from private.audit where action = 'campaign_create' and target = $1`, [id])).rows;
    expect(created).toEqual([{ user_id: ids.shop, detail: expect.objectContaining({ segment: { antes: null, despues: 'rep' }, audience_consent: { antes: null, despues: 1 } }) }]);
    await one(ids.owner!, 'public.admin_campaign_save($1::uuid, $2::jsonb)', [id, JSON.stringify({ ...data, segment: 'all', subject: 'Otro asunto' })]);
    const d = await one<Record<string, unknown>>(ids.owner!, 'public.admin_campaign($1::uuid)', [id]);
    expect(d).toMatchObject({ segment: 'all', subject: 'Otro asunto', audience_total: 7, audience_consent: 4, created_by: 'Tienda', updated_by: 'Albert' });
    const saved = (await db.query<{ user_id: string; detail: Record<string, unknown> }>(`select user_id, detail from private.audit where action = 'campaign_save' and target = $1`, [id])).rows;
    expect(saved).toEqual([{ user_id: ids.owner, detail: {
      segment: { antes: 'rep', despues: 'all' }, subject: { antes: 'Vuelve la camiseta', despues: 'Otro asunto' },
      audience_total: { antes: 3, despues: 7 }, audience_consent: { antes: 1, despues: 4 },
    } }]);
  });

  it('borrar: desaparece y queda en el registro qué era', async () => {
    const id = await one<string>(ids.shop!, 'public.admin_campaign_save(null, $1::jsonb)', [JSON.stringify(data)]);
    await one(ids.shop!, 'public.admin_campaign_delete($1::uuid)', [id]);
    expect(await one(ids.shop!, 'public.admin_campaign($1::uuid)', [id])).toBeNull();
    const del = (await db.query<{ user_id: string; detail: Record<string, unknown> }>(`select user_id, detail from private.audit where action = 'campaign_delete' and target = $1`, [id])).rows;
    expect(del).toEqual([{ user_id: ids.shop, detail: expect.objectContaining({ subject: { antes: 'Vuelve la camiseta', despues: null } }) }]);
    await expect(one(ids.shop!, 'public.admin_campaign_delete($1::uuid)', [id])).rejects.toThrow(/unknown_campaign/);
    await expect(one(ids.shop!, 'public.admin_campaign_save($1::uuid, $2::jsonb)', [randomUUID(), JSON.stringify(data)])).rejects.toThrow(/unknown_campaign/);
  });

  it('mismas reglas que el formulario: asunto ≤ 78, cuerpo ≤ 4.000, sin HTML, segmento válido', async () => {
    const save = (o: object) => one(ids.shop!, 'public.admin_campaign_save(null, $1::jsonb)', [JSON.stringify({ ...data, ...o })]);
    await expect(save({ subject: 'a'.repeat(79) })).rejects.toThrow(/campaign_subject/);
    await expect(save({ subject: '   ' })).rejects.toThrow(/campaign_subject/);
    await expect(save({ body: 'a'.repeat(4001) })).rejects.toThrow(/campaign_body/);
    await expect(save({ body: '' })).rejects.toThrow(/campaign_body/);
    await expect(save({ body: 'Mira <b>esto</b>' })).rejects.toThrow(/campaign_html/);
    await expect(save({ subject: 'Precio &amp; más' })).rejects.toThrow(/campaign_html/);
    await expect(save({ segment: 'nadie' })).rejects.toThrow(/campaign_segment/);
    await expect(save({ subject: 'ñ'.repeat(78), body: 'é'.repeat(4000) })).resolves.toBeTruthy();
    await expect(save({ subject: 'Tú & yo', body: '3 < 5' })).resolves.toBeTruthy();
  });
});

describe('quién puede', () => {
  const calls: [string, () => unknown[]][] = [
    ['public.admin_campaign_audience($1)', () => ['rep']],
    ['public.admin_campaigns()', () => []],
    ['public.admin_campaign($1::uuid)', () => [randomUUID()]],
    ['public.admin_campaign_save(null, $1::jsonb)', () => [JSON.stringify({ segment: 'rep', subject: 'Hola', body: 'Hola' })]],
    ['public.admin_campaign_delete($1::uuid)', () => [randomUUID()]],
  ];

  it('taller, sin segundo factor, inactivo y sesión sin usuario: forbidden; anónimo: ni ejecuta', async () => {
    for (const [sql, args] of calls) {
      await expect(one(ids.workshop!, sql, args()), `taller ${sql}`).rejects.toThrow(/forbidden/);
      await expect(one(ids.owner!, sql, args(), 'aal1'), `aal1 ${sql}`).rejects.toThrow(/forbidden/);
      await expect(one(ids.inactive!, sql, args()), `inactivo ${sql}`).rejects.toThrow(/forbidden/);
      await expect(asUser(db, null, `select ${sql}`, args()), `sin usuario ${sql}`).rejects.toThrow(/forbidden/);
      await expect(as(db, 'anon', `select ${sql}`, args()), `anon ${sql}`).rejects.toThrow(/permission denied/);
    }
  });

  it('nadie lee la tabla de borradores directamente', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(as(db, role, 'select * from public.campaign_drafts')).rejects.toThrow(/permission denied/);
      await expect(as(db, role, `insert into public.campaign_drafts (segment, subject, body, audience_total, audience_consent) values ('rep', 'a', 'b', 0, 0)`)).rejects.toThrow(/permission denied/);
    }
    const rls = (await db.query<{ r: boolean }>(`select relrowsecurity as r from pg_class where oid = 'public.campaign_drafts'::regclass`)).rows[0]!.r;
    expect(rls).toBe(true);
  });

  it('ningún intento fallido deja borradores ni registro', async () => {
    const before = (await db.query<{ n: number }>(`select count(*)::int as n from private.audit where action like 'campaign_%' and user_id = $1`, [ids.workshop])).rows[0]!.n;
    expect(before).toBe(0);
  });
});
