/*
 * Formulario público /customs → CRM: lista cerrada de tipos, tamaños máximos,
 * freno por email y global, y nunca pisa datos de una ficha que ya existe.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { TIPOS_CUSTOM } from '@/modules/customs/form';
import { addStaff, as, asUser, freshDb } from './pg';

let db: PGlite;
let shop: string;
beforeEach(async () => {
  db = await freshDb();
  shop = await addStaff(db, 'tienda', 'Tienda');
});

const submit = (data: object) =>
  as<{ r: string }>(db, 'service_role', 'select public.customs_request_submit($1::jsonb) as r', [JSON.stringify(data)]).then((x) => x[0]!.r);
const count = async (sql: string) => Number((await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0]!.n);
const ok = { email: 'ana@correo.es', texto: 'Una chaqueta pintada a mano, por favor' };

describe('formulario público de customs', () => {
  it('los tipos son los mismos que enseña la web', async () => {
    const rows = (await db.query<{ t: string[] }>('select private.custom_types() as t')).rows;
    expect(rows[0]!.t).toEqual([...TIPOS_CUSTOM]);
    await expect(submit({ ...ok, tipo: 'URGENTE llama al 806' })).rejects.toThrow(/invalid_request/);
    await expect(submit({ ...ok, tipo: 'Prenda a medida' })).resolves.toBeTruthy();
  });

  it('tamaños máximos también en la base', async () => {
    await expect(submit({ ...ok, nombre: 'x'.repeat(121) })).rejects.toThrow(/invalid_request/);
    await expect(submit({ ...ok, presupuesto: '9'.repeat(61) })).rejects.toThrow(/invalid_request/);
    await expect(submit({ ...ok, texto: 'x'.repeat(4001) })).rejects.toThrow(/invalid_request/);
    await expect(submit({ ...ok, email: 'a'.repeat(250) + '@b.es' })).rejects.toThrow(/invalid_email|invalid_request/);
    expect(await count('public.customs')).toBe(0);
  });

  it('como mucho 3 solicitudes por email en 24 h (sin importar mayúsculas); la cuarta no se guarda', async () => {
    await submit(ok);
    await submit({ ...ok, email: 'ANA@correo.es' });
    await submit({ ...ok, email: ' ana@Correo.es' });
    await expect(submit(ok)).rejects.toThrow(/rate_limited/);
    expect(await count(`public.customs`)).toBe(3);
    // Pasado el día, vuelve a poder.
    await db.query(`update public.customs set created_at = now() - interval '25 hours'`);
    await expect(submit(ok)).resolves.toBeTruthy();
  });

  it('y un tope global por hora', async () => {
    for (let i = 0; i < 20; i++) await submit({ ...ok, email: `p${i}@correo.es` });
    await expect(submit({ ...ok, email: 'otra@correo.es' })).rejects.toThrow(/rate_limited/);
    expect(await count(`public.customers where email = 'otra@correo.es'`)).toBe(0);
  });

  it('nunca pisa los datos de una ficha que ya existe; solo rellena lo vacío', async () => {
    await asUser(db, shop, `select public.admin_crm_customer_save(null, $1::jsonb)`, [JSON.stringify({ email: 'ana@correo.es', name: 'Ana Real' })]);
    await submit({ ...ok, nombre: 'Nombre puesto por un tercero' });
    expect((await db.query<{ name: string }>(`select name from public.customers where email = 'ana@correo.es'`)).rows[0]!.name).toBe('Ana Real');
    await submit({ ...ok, email: 'nueva@correo.es', nombre: 'Nueva' });
    expect((await db.query<{ name: string }>(`select name from public.customers where email = 'nueva@correo.es'`)).rows[0]!.name).toBe('Nueva');
  });
});
