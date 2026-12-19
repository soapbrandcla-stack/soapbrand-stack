/*
 * Ajustes y equipo (14) contra Postgres real (PGlite con las migraciones):
 * envíos y tarifa de taller en settings (los lee el checkout: lo que se cobra
 * lo decide la base), datos de empresa (nunca públicos), equipo con «Código 2
 * pasos» leído de auth.mfa_factors, cambios de rol y de activo (nunca a uno
 * mismo, nunca sin dueño activo), invitaciones sin correo y su canje con aal2.
 * Todo auditado en private.audit con el antes y el después. Solo el dueño:
 * tienda, taller, anónimo, aal1 e inactivo fallan en cada función.
 */
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { DEFAULT_SETTINGS, INVITE_DAYS, SETTINGS_LIMITS } from '@/modules/settings/domain';
import { addFactor, addStaff, addUser, as, asUser, CONTACT, createOrder, freshDb, variantId } from './pg';

const HOODIE_L = variantId('hoodie-ajedrez-lavanderia', 'L'); // 65 €
const TEE_M = variantId('tee-pompa-repeat', 'M'); // 35 €

type Settings = { peninsula_cents: number; free_from_cents: number; baleares_cents: number; workshop_rate_cents: number;
  company: { legal_name: string; tax_id: string; address: string; email: string } };
type Member = { id: string; name: string; role: string; active: boolean; mfa: boolean; me: boolean };
type Invite = { id: string; email: string; name: string; role: string; created_at: string; expires_at: string; revoked_at: string | null;
  accepted_at: string | null; invited_by: string | null };
type Team = { members: Member[]; invites: Invite[] };

let db: PGlite;
let owner: string, shop: string, workshop: string, inactive: string;
beforeEach(async () => {
  db = await freshDb();
  owner = await addStaff(db, 'dueno', 'Albert');
  shop = await addStaff(db, 'tienda', 'Tienda');
  workshop = await addStaff(db, 'taller', 'Marta');
  inactive = await addStaff(db, 'dueno', 'Antiguo');
  await db.query('update public.staff set active = false where user_id = $1', [inactive]);
});

const one = async <T,>(user: string | null, sql: string, params: unknown[] = [], aal?: string) =>
  (await asUser<{ r: T }>(db, user, `select ${sql} as r`, params, aal))[0]!.r;
const settings = (user: string = owner) => one<Settings>(user, 'public.admin_settings()');
const SHIP = { peninsula_cents: 550, free_from_cents: 12000, baleares_cents: 890, workshop_rate_cents: 1500 };
const save = (data: object, user: string = owner) => one<Settings>(user, 'public.admin_settings_save($1::jsonb)', [JSON.stringify(data)]);
const saveCompany = (data: object, user: string = owner) => one<Settings>(user, 'public.admin_settings_company_save($1::jsonb)', [JSON.stringify(data)]);
const team = (user: string = owner) => one<Team>(user, 'public.admin_team()');
const setRole = (target: string, role: string, user: string = owner) => one<Member>(user, 'public.admin_team_set_role($1::uuid, $2)', [target, role]);
const setActive = (target: string, active: boolean, user: string = owner) => one<Member>(user, 'public.admin_team_set_active($1::uuid, $2)', [target, active]);
const invite = (email: string, name = 'Ana', role = 'tienda', user: string = owner) =>
  one<Invite>(user, 'public.admin_invite_create($1, $2, $3)', [email, name, role]);
const revoke = (id: string, user: string = owner) => one<Invite>(user, 'public.admin_invite_revoke($1::uuid)', [id]);
const mine = (user: string, aal = 'aal1') => one<boolean>(user, 'public.panel_invite_mine()', [], aal);
const claim = (user: string, aal = 'aal2') => one<{ name: string; role: string }>(user, 'public.panel_invite_claim()', [], aal);
const whoami = (user: string) => one<{ name: string; role: string } | null>(user, 'public.admin_whoami()');
// Cada pedido con su propio correo y sin dejar reservas: solo interesa el envío que cobra la base.
let n = 0;
const order = async (items: { variant_id: string; quantity: number }[], contact: object = {}) => {
  const s = await createOrder(db, items, { contact: { ...CONTACT, email: `cliente${++n}@example.com`, ...contact } });
  await db.exec('delete from public.holds');
  return s;
};
const audit = async (action: string) => (await db.query<{ user_id: string | null; origin: string; target: string | null; detail: Record<string, unknown> }>(
  'select user_id, origin, target, detail from private.audit where action = $1 order by id', [action])).rows;

describe('envíos y tarifa de taller', () => {
  it('sin ajustes guardados, los de siempre (490 / 10000 / 790 y 12 €/h) y sin datos de empresa', async () => {
    expect(await settings()).toEqual({
      peninsula_cents: 490, free_from_cents: 10000, baleares_cents: 790, workshop_rate_cents: 1200,
      company: { legal_name: '', tax_id: '', address: '', email: '' },
    });
  });

  it('mismos límites que en TS (una prueba los compara)', async () => {
    const spec = (await db.query<{ field: string; min_cents: number; max_cents: number; default_cents: number }>(
      'select field, min_cents, max_cents, default_cents from private.settings_spec()')).rows;
    const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()) as keyof typeof SETTINGS_LIMITS;
    for (const s of spec) {
      expect({ min: s.min_cents, max: s.max_cents }, s.field).toEqual(SETTINGS_LIMITS[camel(s.field)]);
      expect(s.default_cents, s.field).toBe(DEFAULT_SETTINGS[camel(s.field)]);
    }
    expect(spec).toHaveLength(4);
  });

  it('el dueño los guarda en céntimos y queda en el registro con el antes y el después', async () => {
    expect(await save(SHIP)).toMatchObject(SHIP);
    expect(await settings()).toMatchObject(SHIP);
    const log = await audit('settings_save');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ user_id: owner, origin: 'panel', detail: {
      peninsula_cents: { antes: 490, despues: 550 }, free_from_cents: { antes: 10000, despues: 12000 },
      baleares_cents: { antes: 790, despues: 890 }, workshop_rate_cents: { antes: 1200, despues: 1500 },
    } });
    // Guardar lo mismo no deja rastro.
    await save(SHIP);
    expect(await audit('settings_save')).toHaveLength(1);
  });

  it('fuera de límites, con decimales, como texto o sin algún importe: no se guarda nada', async () => {
    for (const bad of [
      { ...SHIP, peninsula_cents: 5001 }, { ...SHIP, baleares_cents: -1 }, { ...SHIP, free_from_cents: 999 }, { ...SHIP, free_from_cents: 100001 },
      { ...SHIP, workshop_rate_cents: 99 }, { ...SHIP, workshop_rate_cents: 20001 }, { ...SHIP, peninsula_cents: 4.5 }, { ...SHIP, peninsula_cents: '490' },
      { peninsula_cents: 490, free_from_cents: 10000, baleares_cents: 790 },
    ]) await expect(save(bad), JSON.stringify(bad)).rejects.toThrow(/settings_range/);
    await expect(one(owner, 'public.admin_settings_save(null)')).rejects.toThrow(/settings_range/);
    expect(await settings()).toMatchObject({ peninsula_cents: 490, workshop_rate_cents: 1200 });
    expect(await save({ peninsula_cents: 0, free_from_cents: 1000, baleares_cents: 5000, workshop_rate_cents: 20000 })).toMatchObject({ peninsula_cents: 0 });
  });

  it('la tarifa de taller alimenta los márgenes (private.workshop_rate)', async () => {
    await save(SHIP);
    expect((await db.query<{ r: number }>('select private.workshop_rate() as r')).rows[0]!.r).toBe(1500);
  });

  it('el checkout cobra el envío configurado: península, gratis desde el nuevo umbral y Baleares', async () => {
    await save(SHIP);
    const pen = await order([{ variant_id: TEE_M, quantity: 2 }]); // 70 €
    expect(pen).toMatchObject({ items_cents: 7000, shipping_cents: 550, total_cents: 7550 });
    const under = await order([{ variant_id: HOODIE_L, quantity: 1 }, { variant_id: TEE_M, quantity: 1 }]); // 100 € < 120 €
    expect(under.shipping_cents).toBe(550);
    const free = await order([{ variant_id: TEE_M, quantity: 4 }]); // 140 €
    expect(free.shipping_cents).toBe(0);
    const bal = await order([{ variant_id: TEE_M, quantity: 4 }], { postal_code: '07001', city: 'Palma' });
    expect(bal).toMatchObject({ shipping_cents: 890, total_cents: 14890 });
    // Canarias, Ceuta y Melilla: sin envío, como siempre.
    await expect(order([{ variant_id: TEE_M, quantity: 1 }], { postal_code: '38001' })).rejects.toThrow('shipping_zone_unavailable');
  });

  it('sin ajustes (o con una fila rota), el checkout cobra lo de siempre', async () => {
    expect((await order([{ variant_id: TEE_M, quantity: 2 }])).shipping_cents).toBe(490);
    expect((await order([{ variant_id: HOODIE_L, quantity: 1 }, { variant_id: TEE_M, quantity: 1 }])).shipping_cents).toBe(0);
    expect((await order([{ variant_id: TEE_M, quantity: 1 }], { postal_code: '07001' })).shipping_cents).toBe(790);
    await save(SHIP);
    await db.exec(`delete from public.settings where key like 'shipping_%'`);
    await db.exec(`insert into public.settings (key, value) values ('shipping_baleares_cents', '"mucho"'::jsonb), ('shipping_peninsula_cents', '4.5'::jsonb)`);
    expect((await order([{ variant_id: TEE_M, quantity: 2 }])).shipping_cents).toBe(490);
    expect((await order([{ variant_id: TEE_M, quantity: 1 }], { postal_code: '07001' })).shipping_cents).toBe(790);
  });

  it('una fila fuera de límites (escrita a mano) se ignora al leer: se cobra, se enseña y se lee lo de siempre', async () => {
    await db.exec(`insert into public.settings (key, value) values ('shipping_free_from_cents', '0'::jsonb), ('shipping_peninsula_cents', '999999999'::jsonb),
      ('shipping_baleares_cents', '890'::jsonb) on conflict (key) do update set value = excluded.value`);
    await db.exec(`update public.settings set value = '20001'::jsonb where key = 'workshop_rate_cents'`);
    // Gratis desde 0 € no vale: se cobra la península de siempre (4,90 €, gratis desde 100 €). Baleares, dentro de límites, sí.
    expect((await order([{ variant_id: TEE_M, quantity: 1 }])).shipping_cents).toBe(490);
    expect((await order([{ variant_id: TEE_M, quantity: 1 }], { postal_code: '07001' })).shipping_cents).toBe(890);
    const pub = (await as<{ r: object }>(db, 'anon', 'select public.shipping_rates_public() as r'))[0]!.r;
    expect(pub).toEqual({ peninsula_cents: 490, free_from_cents: 10000, baleares_cents: 890 });
    expect(await settings()).toMatchObject({ peninsula_cents: 490, free_from_cents: 10000, baleares_cents: 890, workshop_rate_cents: 1200 });
    expect((await db.query<{ r: number }>('select private.workshop_rate() as r')).rows[0]!.r).toBe(1200);
    // En el límite exacto, sí vale.
    await db.exec(`update public.settings set value = '1000'::jsonb where key = 'shipping_free_from_cents'`);
    expect((await settings()).free_from_cents).toBe(1000);
  });

  it('la tienda lee las tarifas con la clave pública (anon): solo los tres importes de envío', async () => {
    const read = async () => (await as<{ r: object }>(db, 'anon', 'select public.shipping_rates_public() as r'))[0]!.r;
    expect(await read()).toEqual({ peninsula_cents: 490, free_from_cents: 10000, baleares_cents: 790 });
    await save(SHIP);
    await saveCompany({ legal_name: 'Taller Ejemplo SL', tax_id: 'B12345678', address: 'Calle Uno 1', email: 'hola@ejemplo.es' });
    expect(await read()).toEqual({ peninsula_cents: 550, free_from_cents: 12000, baleares_cents: 890 });
    await expect(as(db, 'anon', 'select * from public.settings')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'authenticated', 'select * from public.settings')).rejects.toThrow(/permission denied/);
  });
});

describe('datos de empresa (solo documentos internos, nunca en la tienda)', () => {
  const CO = { legal_name: 'Taller Ejemplo SL', tax_id: 'b-12345678', address: 'Calle Uno 1, 28001 Madrid', email: 'Hola@Ejemplo.ES' };

  it('se guardan normalizados y auditados', async () => {
    expect((await saveCompany(CO)).company).toEqual({ legal_name: 'Taller Ejemplo SL', tax_id: 'B12345678', address: 'Calle Uno 1, 28001 Madrid', email: 'hola@ejemplo.es' });
    const log = await audit('company_save');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ user_id: owner, origin: 'panel', detail: { tax_id: { antes: '', despues: 'B12345678' } } });
    await saveCompany(CO);
    expect(await audit('company_save')).toHaveLength(1);
  });

  it('vacíos valen (aún no hay datos); formatos y longitudes como en TS', async () => {
    expect((await saveCompany({ legal_name: '', tax_id: '', address: '', email: '' })).company.tax_id).toBe('');
    for (const bad of [{ ...CO, tax_id: '1234' }, { ...CO, tax_id: 'I12345678' }, { ...CO, email: 'no-es-correo' }, { ...CO, legal_name: 'x'.repeat(121) },
      { ...CO, address: 'x'.repeat(201) }, { ...CO, address: 'Uno\nDos' }, { ...CO, legal_name: 7 }]) {
      await expect(saveCompany(bad), JSON.stringify(bad)).rejects.toThrow(/invalid_company/);
    }
  });
});

describe('equipo', () => {
  it('personas con su rol, si están activas y su «Código 2 pasos» (app TOTP verificada), sin correos ni secretos', async () => {
    await addFactor(db, owner);
    await addFactor(db, shop, 'unverified');
    await addFactor(db, workshop, 'verified', 'webauthn');
    const t = await team();
    expect(t.members).toEqual([
      { id: owner, name: 'Albert', role: 'dueno', active: true, mfa: true, me: true },
      { id: shop, name: 'Tienda', role: 'tienda', active: true, mfa: false, me: false },
      { id: workshop, name: 'Marta', role: 'taller', active: true, mfa: false, me: false },
      { id: inactive, name: 'Antiguo', role: 'dueno', active: false, mfa: false, me: false },
    ]);
    expect(JSON.stringify(t)).not.toMatch(/soapbrxnd\.test|SECRETO/);
    expect(t.invites).toEqual([]);
  });

  it('el dueño cambia el rol de otra persona; queda en el registro', async () => {
    expect(await setRole(shop, 'taller')).toMatchObject({ id: shop, role: 'taller' });
    expect(await whoami(shop)).toMatchObject({ role: 'taller' });
    expect((await audit('team_role')).at(-1)).toMatchObject({ user_id: owner, origin: 'panel', target: shop,
      detail: { rol: { antes: 'tienda', despues: 'taller' }, nombre: 'Tienda' } });
    // El mismo rol: nada que cambiar ni que apuntar.
    await setRole(shop, 'taller');
    expect(await audit('team_role')).toHaveLength(1);
  });

  it('una sola entrada en el registro por cambio hecho desde el panel; por SQL directo, la del trigger', async () => {
    const before = (await audit('staff_update')).length; // la del montaje (desactivar a «Antiguo» por SQL)
    await setRole(shop, 'taller');
    await setActive(workshop, false);
    expect(await audit('team_role')).toHaveLength(1);
    expect(await audit('team_active')).toHaveLength(1);
    expect(await audit('staff_update')).toHaveLength(before);
    // En la misma transacción, después del panel, un cambio por SQL sí queda (el aviso no se queda puesto).
    await db.exec('begin');
    await setRole(shop, 'tienda');
    await db.query(`update public.staff set name = 'Marta R.' where user_id = $1`, [workshop]);
    await db.exec('commit');
    expect(await audit('team_role')).toHaveLength(2);
    expect((await audit('staff_update')).slice(before).map((r) => r.target)).toEqual([workshop]);
  });

  it('nadie se cambia el rol ni se desactiva a sí mismo', async () => {
    const second = await addStaff(db, 'dueno', 'Segunda');
    await expect(setRole(owner, 'tienda')).rejects.toThrow(/self_change/);
    await expect(setActive(owner, false)).rejects.toThrow(/self_change/);
    await expect(setRole(second, 'tienda', second)).rejects.toThrow(/self_change/);
    expect(await audit('team_role')).toEqual([]);
  });

  it('el último dueño activo no se baja de rol ni se desactiva (ni por SQL)', async () => {
    await expect(setRole(owner, 'tienda')).rejects.toThrow(/last_owner/);
    await expect(setActive(owner, false)).rejects.toThrow(/last_owner/);
    await expect(db.query(`update public.staff set role = 'tienda' where user_id = $1`, [owner])).rejects.toThrow(/last_owner/);
    await expect(db.query(`update public.staff set active = false where user_id = $1`, [owner])).rejects.toThrow(/last_owner/);
    await expect(db.query(`delete from public.staff where user_id = $1`, [owner])).rejects.toThrow(/last_owner/);
    // Con otro dueño activo, sí se puede bajar a uno (no a uno mismo).
    const second = await addStaff(db, 'dueno', 'Segunda');
    expect(await setRole(second, 'tienda')).toMatchObject({ role: 'tienda' });
    await expect(setRole(owner, 'tienda', second)).rejects.toThrow(/forbidden/);
  });

  it('dos cambios del equipo a la vez (por SQL o por el panel) van uno detrás de otro: el trigger toma el cerrojo de los dueños', async () => {
    const ownerLocks = async () => (await db.query<{ n: number }>(
      `select count(*)::int as n from pg_locks where locktype = 'advisory' and granted and objid = (hashtext('staff_owners')::bigint & 4294967295)::oid`)).rows[0]!.n;
    for (const sql of [`update public.staff set role = 'taller' where user_id = $1`, `update public.staff set active = false where user_id = $1`,
      `delete from public.staff where user_id = $1`]) {
      await db.exec('begin');
      try {
        await db.query(sql, [shop]);
        expect(await ownerLocks(), sql).toBe(1);
      } finally {
        await db.exec('rollback');
      }
    }
    // Cambiar solo el nombre no toca a los dueños: sin cerrojo.
    await db.exec('begin');
    await db.query(`update public.staff set name = 'Tienda 2' where user_id = $1`, [shop]);
    expect(await ownerLocks()).toBe(0);
    await db.exec('rollback');
    // El panel toma el mismo cerrojo antes que las filas (mismo orden: sin bloqueos cruzados).
    const fn = (await db.query<{ src: string }>(`select prosrc as src from pg_proc where proname = 'team_target'`)).rows[0]!.src;
    expect(fn.indexOf("hashtext('staff_owners')")).toBeGreaterThan(-1);
    expect(fn.indexOf("hashtext('staff_owners')")).toBeLessThan(fn.indexOf('for update'));
    // Y la comprobación del trigger bloquea a los otros dueños activos (en REPEATABLE READ, un cambio cruzado falla en vez de pasar).
    const trg = (await db.query<{ src: string }>(`select prosrc as src from pg_proc where proname = 'staff_keep_owner'`)).rows[0]!.src;
    expect(trg).toMatch(/for update/);
  });

  it('desactivar corta el acceso aunque tenga sesión; reactivar lo devuelve; todo auditado', async () => {
    expect(await setActive(shop, false)).toMatchObject({ active: false });
    await expect(one(shop, 'public.admin_content()')).rejects.toThrow(/forbidden/);
    expect(await whoami(shop)).toBeNull();
    expect(await setActive(shop, true)).toMatchObject({ active: true });
    expect(await one(shop, 'public.admin_content()')).toEqual([]);
    expect((await audit('team_active')).map((r) => r.detail)).toEqual([
      { activo: { antes: true, despues: false }, nombre: 'Tienda' }, { activo: { antes: false, despues: true }, nombre: 'Tienda' }]);
    expect((await audit('team_active'))[0]).toMatchObject({ user_id: owner, origin: 'panel', target: shop });
    // Reactivar a un dueño antiguo también.
    expect(await setActive(inactive, true)).toMatchObject({ active: true, role: 'dueno' });
  });

  it('rol desconocido o persona que no está', async () => {
    await expect(setRole(shop, 'jefe')).rejects.toThrow(/invalid_role/);
    await expect(setRole(randomUUID(), 'tienda')).rejects.toThrow(/unknown_member/);
    await expect(setActive(randomUUID(), false)).rejects.toThrow(/unknown_member/);
  });
});

describe('invitaciones (no se manda ningún correo)', () => {
  it('pendiente con correo normalizado, rol, quién invitó y caducidad a los 7 días; auditada', async () => {
    const i = await invite('  Ana@Ejemplo.ES ', '  Ana  ', 'taller');
    expect(i).toMatchObject({ email: 'ana@ejemplo.es', name: 'Ana', role: 'taller', invited_by: 'Albert', revoked_at: null, accepted_at: null });
    const days = (Date.parse(i.expires_at) - Date.parse(i.created_at)) / 86_400_000;
    expect(days).toBe(INVITE_DAYS);
    expect((await team()).invites.map((x) => x.id)).toEqual([i.id]);
    expect((await audit('invite_create'))[0]).toMatchObject({ user_id: owner, origin: 'panel', target: i.id,
      detail: { correo: { antes: null, despues: 'ana@ejemplo.es' }, rol: { antes: null, despues: 'taller' } } });
  });

  it('datos que no valen, alguien que ya es del equipo o una invitación vigente para el mismo correo', async () => {
    await expect(invite('ana')).rejects.toThrow(/invalid_invite/);
    await expect(invite('ana@ejemplo.es', ' ')).rejects.toThrow(/invalid_invite/);
    await expect(invite('ana@ejemplo.es', 'x'.repeat(81))).rejects.toThrow(/invalid_invite/);
    await expect(invite('ana@ejemplo.es', 'Ana', 'jefe')).rejects.toThrow(/invalid_invite/);
    await expect(invite('TIENDA@soapbrxnd.test')).rejects.toThrow(/already_staff/);
    await expect(invite('antiguo@soapbrxnd.test')).rejects.toThrow(/already_staff/);
    await invite('ana@ejemplo.es');
    await expect(invite('ANA@ejemplo.es', 'Otra', 'taller')).rejects.toThrow(/invite_exists/);
    // Caducada: se puede volver a invitar.
    await db.exec(`update public.staff_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'`);
    expect((await invite('ana@ejemplo.es', 'Ana', 'taller')).role).toBe('taller');
  });

  it('revocar una pendiente; dos veces o una que no existe, no', async () => {
    const i = await invite('ana@ejemplo.es');
    expect((await revoke(i.id)).revoked_at).not.toBeNull();
    expect((await team()).invites).toEqual([]);
    await expect(revoke(i.id)).rejects.toThrow(/invite_closed/);
    await expect(revoke(randomUUID())).rejects.toThrow(/unknown_invite/);
    expect((await audit('invite_revoke'))[0]).toMatchObject({ user_id: owner, origin: 'panel', target: i.id,
      detail: { estado: { antes: 'pendiente', despues: 'revocada' }, correo: 'ana@ejemplo.es' } });
  });

  it('canje: con su propio correo y el segundo factor (aal2) entra en el equipo con el rol de la invitación', async () => {
    const i = await invite('ana@ejemplo.es', 'Ana', 'taller');
    const ana = await addUser(db, 'Ana@Ejemplo.es');
    // Tras el código del correo (aal1) el acceso pregunta si tiene invitación: sí (solo dice sí o no, y solo de sí misma).
    expect(await mine(ana)).toBe(true);
    // Sin segundo factor, no se canjea.
    await expect(claim(ana, 'aal1')).rejects.toThrow(/forbidden/);
    expect(await whoami(ana)).toBeNull();
    expect(await claim(ana)).toEqual({ name: 'Ana', role: 'taller' });
    expect(await whoami(ana)).toMatchObject({ name: 'Ana', role: 'taller' });
    expect(await one(ana, 'public.admin_workshop()')).toBeTruthy();
    // Ya canjeada: ni otra vez ni aparece como pendiente.
    expect(await mine(ana)).toBe(false);
    await expect(claim(ana)).rejects.toThrow(/already_staff/);
    expect((await team()).invites).toEqual([]);
    const row = (await db.query<{ accepted_at: string | null; accepted_by: string }>('select accepted_at, accepted_by from public.staff_invites where id = $1', [i.id])).rows[0]!;
    expect(row.accepted_by).toBe(ana);
    expect((await audit('invite_claim'))[0]).toMatchObject({ user_id: ana, origin: 'panel', target: i.id,
      detail: { estado: { antes: 'pendiente', despues: 'aceptada' }, correo: 'ana@ejemplo.es', rol: 'taller' } });
    // Una sola entrada por cambio: la del canje (el trigger de staff no repite la suya).
    expect((await audit('staff_insert')).filter((r) => r.target === ana)).toEqual([]);
  });

  it('no se canjea una caducada, una revocada, una de otro correo ni con el correo sin confirmar', async () => {
    const other = await addUser(db, 'otra@ejemplo.es');
    await invite('ana@ejemplo.es');
    expect(await mine(other)).toBe(false);
    await expect(claim(other)).rejects.toThrow(/no_invite/);

    const ana = await addUser(db, 'ana@ejemplo.es', false);
    expect(await mine(ana)).toBe(false);
    await expect(claim(ana)).rejects.toThrow(/no_invite/);
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [ana]);

    await db.exec(`update public.staff_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 second'`);
    expect(await mine(ana)).toBe(false);
    await expect(claim(ana)).rejects.toThrow(/no_invite/);

    const fresh = await invite('ana@ejemplo.es');
    await revoke(fresh.id);
    expect(await mine(ana)).toBe(false);
    await expect(claim(ana)).rejects.toThrow(/no_invite/);
    expect(await whoami(ana)).toBeNull();
    expect(await audit('invite_claim')).toEqual([]);
  });

  it('alguien que ya estuvo en el equipo (desactivado) no se reactiva con una invitación', async () => {
    await db.query(`insert into public.staff_invites (email, name, role, expires_at) values ('antiguo@soapbrxnd.test', 'Antiguo', 'dueno', now() + interval '1 day')`);
    await expect(claim(inactive)).rejects.toThrow(/already_staff/);
    expect(await mine(inactive)).toBe(false);
    expect(await whoami(inactive)).toBeNull();
  });

  it('sin sesión: ni preguntar ni canjear', async () => {
    expect(await one<boolean>(null, 'public.panel_invite_mine()')).toBe(false);
    await expect(one(null, 'public.panel_invite_claim()')).rejects.toThrow(/forbidden/);
    await expect(as(db, 'anon', 'select public.panel_invite_mine()')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', 'select public.panel_invite_claim()')).rejects.toThrow(/permission denied/);
  });

  it('la tabla de invitaciones no se lee ni se escribe directamente', async () => {
    await expect(as(db, 'anon', 'select * from public.staff_invites')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, 'select * from public.staff_invites')).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, `insert into public.staff_invites (email, name, role, expires_at) values ('x@y.es', 'X', 'dueno', now() + interval '1 day')`))
      .rejects.toThrow(/permission denied/);
  });
});

describe('cuenta de acceso preparada (clave de servicio, solo en el servidor)', () => {
  const bind = (inv: string, user: string | null, created = true) =>
    as(db, 'service_role', 'select public.invite_account_set($1::uuid, $2::uuid, $3)', [inv, user, created]);
  const stale = async () => (await as<{ id: string }>(db, 'service_role', 'select id from public.invite_accounts_stale() as id')).map((r) => r.id).sort();
  const bound = async (inv: string) => (await db.query<{ auth_user_id: string | null; auth_user_created: boolean }>(
    'select auth_user_id, auth_user_created from public.staff_invites where id = $1', [inv])).rows[0]!;

  it('la invitación guarda el id de la cuenta creada (comprobando que el correo es el suyo); queda en el registro', async () => {
    const i = await invite('ana@ejemplo.es');
    const ana = await addUser(db, 'ana@ejemplo.es');
    await bind(i.id, ana);
    expect(await bound(i.id)).toEqual({ auth_user_id: ana, auth_user_created: true });
    expect((await audit('invite_account'))[0]).toMatchObject({ target: i.id, detail: { cuenta: { antes: null, despues: 'preparada' } } });
    // Si ya existía (sin id de createUser), se busca por el correo guardado y no cuenta como creada por el panel.
    const j = await invite('luis@ejemplo.es');
    const luis = await addUser(db, 'luis@ejemplo.es');
    await bind(j.id, null, true);
    expect(await bound(j.id)).toEqual({ auth_user_id: luis, auth_user_created: false });
  });

  it('otra cuenta, una invitación cerrada, alguien del equipo o una invitación que no existe: no', async () => {
    const i = await invite('ana@ejemplo.es');
    const other = await addUser(db, 'otra@ejemplo.es');
    await expect(bind(i.id, other)).rejects.toThrow(/account_mismatch/);
    await expect(bind(i.id, null)).rejects.toThrow(/account_mismatch/);
    await expect(bind(randomUUID(), other)).rejects.toThrow(/unknown_invite/);
    await db.query(`update auth.users set email = 'ana@ejemplo.es' where id = $1`, [shop]);
    await expect(bind(i.id, shop)).rejects.toThrow(/already_staff/);
    await revoke(i.id);
    const ana = await addUser(db, 'ana@ejemplo.es');
    await expect(bind(i.id, ana)).rejects.toThrow(/invite_closed/);
    expect(await audit('invite_account')).toEqual([]);
  });

  it('con cuenta guardada, solo esa cuenta canjea la invitación (aunque otra llegue a tener el mismo correo)', async () => {
    const i = await invite('ana@ejemplo.es', 'Ana', 'dueno');
    const ana = await addUser(db, 'ana@ejemplo.es');
    await bind(i.id, ana);
    // Alguien que cambió su correo al de la invitación (con «Confirm email» desactivado, por ejemplo).
    const impostor = await addUser(db, 'ana@ejemplo.es');
    expect(await mine(impostor)).toBe(false);
    await expect(claim(impostor)).rejects.toThrow(/no_invite/);
    expect(await whoami(impostor)).toBeNull();
    expect(await mine(ana)).toBe(true);
    expect(await claim(ana)).toEqual({ name: 'Ana', role: 'dueno' });
  });

  it('revocada o caducada sin canjear: su cuenta (creada por el panel, sin staff ni otra invitación vigente) se puede borrar', async () => {
    const a = await invite('ana@ejemplo.es');
    const ana = await addUser(db, 'ana@ejemplo.es');
    await bind(a.id, ana);
    const b = await invite('bea@ejemplo.es');
    const bea = await addUser(db, 'bea@ejemplo.es');
    await bind(b.id, bea);
    const c = await invite('cris@ejemplo.es');
    const cris = await addUser(db, 'cris@ejemplo.es');
    await bind(c.id, cris, false); // ya existía: no es del panel, no se borra
    expect(await stale()).toEqual([]); // vigentes: nada
    await revoke(a.id);
    await revoke(c.id);
    await db.query(`update public.staff_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1`, [b.id]);
    expect(await stale()).toEqual([ana, bea].sort());
    // Otra invitación vigente para el mismo correo (la cuenta se reutiliza): no se borra.
    await invite('bea@ejemplo.es');
    expect(await stale()).toEqual([ana]);
    // Si ya tiene fila en staff (por lo que sea), tampoco.
    await db.query(`insert into public.staff (user_id, name, role) values ($1, 'Ana', 'tienda')`, [ana]);
    expect(await stale()).toEqual([]);
    await db.query('delete from public.staff where user_id = $1', [ana]);
    // Borrada la cuenta, la invitación se queda sin ella y ya no sale.
    await db.query('delete from auth.users where id = $1', [ana]);
    expect((await bound(a.id)).auth_user_id).toBeNull();
    expect(await stale()).toEqual([]);
  });

  it('una canjeada nunca: su cuenta es del equipo', async () => {
    const i = await invite('ana@ejemplo.es');
    const ana = await addUser(db, 'ana@ejemplo.es');
    await bind(i.id, ana);
    await claim(ana);
    await db.query(`update public.staff_invites set expires_at = now() - interval '1 second', created_at = now() - interval '8 days' where id = $1`, [i.id]);
    await db.query(`update public.staff set active = false where user_id = $1`, [ana]);
    expect(await stale()).toEqual([]);
  });

  it('solo la clave de servicio: ni el dueño con su sesión ni anon', async () => {
    const i = await invite('ana@ejemplo.es');
    const ana = await addUser(db, 'ana@ejemplo.es');
    for (const [sql, args] of [['public.invite_account_set($1::uuid, $2::uuid, true)', [i.id, ana]], ['public.invite_accounts_stale()', []]] as const) {
      await expect(asUser(db, owner, `select ${sql}`, [...args]), sql).rejects.toThrow(/permission denied/);
      await expect(as(db, 'anon', `select ${sql}`, [...args]), sql).rejects.toThrow(/permission denied/);
    }
  });
});

describe('solo el dueño: tienda, taller, anónimo, aal1 e inactivo fallan en cada función', () => {
  const CALLS: [string, () => unknown[]][] = [
    ['public.admin_settings()', () => []],
    ['public.admin_settings_save($1::jsonb)', () => [JSON.stringify(SHIP)]],
    ['public.admin_settings_company_save($1::jsonb)', () => [JSON.stringify({ legal_name: 'X', tax_id: '', address: '', email: '' })]],
    ['public.admin_team()', () => []],
    ['public.admin_team_set_role($1::uuid, $2)', () => [shop, 'taller']],
    ['public.admin_team_set_active($1::uuid, $2)', () => [shop, false]],
    ['public.admin_invite_create($1, $2, $3)', () => ['ana@ejemplo.es', 'Ana', 'tienda']],
    ['public.admin_invite_revoke($1::uuid)', () => [randomUUID()]],
  ];

  it('cada función de dueño, con argumentos válidos', async () => {
    const who: [string, string, string][] = [['tienda', shop, 'aal2'], ['taller', workshop, 'aal2'], ['dueño sin aal2', owner, 'aal1'], ['dueño inactivo', inactive, 'aal2']];
    for (const [sql, args] of CALLS) {
      for (const [label, user, aal] of who) {
        await expect(asUser(db, user, `select ${sql}`, args(), aal), `${label}: ${sql}`).rejects.toThrow(/forbidden/);
      }
      await expect(as(db, 'anon', `select ${sql}`, args()), `anon: ${sql}`).rejects.toThrow(/permission denied/);
      await expect(asUser(db, null, `select ${sql}`, args()), `sin usuario: ${sql}`).rejects.toThrow(/forbidden/);
    }
    // Nada ha cambiado.
    expect(await whoami(shop)).toMatchObject({ role: 'tienda' });
    expect((await team()).invites).toEqual([]);
    expect(await audit('settings_save')).toEqual([]);
  });
});
