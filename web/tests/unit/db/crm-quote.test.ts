/*
 * Datos de empresa para el presupuesto de un custom (admin_crm_quote_company):
 * dueño y tienda (customs) los leen; el NIF no sale salvo que el dueño lo active.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addStaff, as, asUser, freshDb } from './pg';

let db: PGlite;
const ids: Record<string, string> = {};
const company = { legal_name: 'Taller de ejemplo S.L.', tax_id: 'B12345678', address: 'Calle de ejemplo 1, Valencia', email: 'hola@ejemplo.es' };
const read = (user: string, aal = 'aal2') => asUser<{ r: Record<string, unknown> }>(db, user, 'select public.admin_crm_quote_company() as r', [], aal).then((r) => r[0]!.r);

beforeAll(async () => {
  db = await freshDb();
  ids.owner = await addStaff(db, 'dueno', 'Albert');
  ids.shop = await addStaff(db, 'tienda', 'Tienda');
  ids.workshop = await addStaff(db, 'taller', 'Taller');
  ids.inactive = await addStaff(db, 'tienda', 'Antigua');
  await db.query('update public.staff set active = false where user_id = $1', [ids.inactive]);
}, 60_000);

describe('admin_crm_quote_company', () => {
  it('sin datos en Ajustes: textos vacíos y sin NIF', async () => {
    expect(await read(ids.owner!)).toEqual({ legal_name: '', address: '', email: '', tax_id: null, show_tax_id: false });
  });

  it('dueño y tienda leen razón social, dirección y correo; el NIF no sale', async () => {
    await asUser(db, ids.owner!, 'select public.admin_settings_company_save($1::jsonb)', [JSON.stringify(company)]);
    for (const who of [ids.owner!, ids.shop!]) {
      expect(await read(who)).toEqual({ legal_name: company.legal_name, address: company.address, email: company.email, tax_id: null, show_tax_id: false });
    }
  });

  it('con el NIF activado por el dueño (ajuste quote_show_tax_id) sí sale', async () => {
    await db.query(`insert into public.settings (key, value) values ('quote_show_tax_id', 'true'::jsonb)`);
    expect(await read(ids.shop!)).toMatchObject({ tax_id: 'B12345678', show_tax_id: true });
    await db.query(`delete from public.settings where key = 'quote_show_tax_id'`);
  });

  it('taller, sin segundo factor, inactivo y anónimo: fallan', async () => {
    await expect(read(ids.workshop!)).rejects.toThrow(/forbidden/);
    await expect(read(ids.owner!, 'aal1')).rejects.toThrow(/forbidden/);
    await expect(read(ids.inactive!)).rejects.toThrow(/forbidden/);
    await expect(as(db, 'anon', 'select public.admin_crm_quote_company()')).rejects.toThrow(/permission denied/);
  });
});
