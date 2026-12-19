/*
 * Frontera de permisos del panel: TODAS las funciones admin_* (las de hoy y
 * las que se añadan) fallan para quien no debe usarlas. Se listan desde
 * pg_proc, así que una función nueva sin require_role rompe este test.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addStaff, as, asUser, freshDb } from './pg';

let db: PGlite;
let fns: { name: string; call: string }[];
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await freshDb();
  ids.owner = await addStaff(db, 'dueno', 'Albert');
  ids.shop = await addStaff(db, 'tienda', 'Tienda');
  ids.workshop = await addStaff(db, 'taller', 'Taller');
  ids.inactive = await addStaff(db, 'dueno', 'Antiguo');
  await db.query('update public.staff set active = false where user_id = $1', [ids.inactive]);
  ids.stranger = randomUUID();
  await db.query('insert into auth.users (id, email) values ($1, $2)', [ids.stranger, 'cliente@correo.es']);
  // admin_whoami no exige segundo factor a propósito (el acceso lo usa para saber qué paso toca) y solo devuelve lo propio.
  const rows = (await db.query<{ name: string; args: string }>(`
    select p.proname as name, oidvectortypes(p.proargtypes) as args from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\\_%' and p.proname <> 'admin_whoami'
    order by 1`)).rows;
  fns = rows.map((r) => ({ name: r.name, call: `public.${r.name}(${r.args ? r.args.split(', ').map((t) => `null::${t}`).join(', ') : ''})` }));
}, 60_000);

// El Taller es del dueño y del taller (spec general); la tienda no lo ve ni lo escribe.
const WORKSHOP = ['admin_workshop', 'admin_work_order', 'admin_workshop_options', 'admin_materials', 'admin_work_order_save',
  'admin_work_order_move', 'admin_time_log', 'admin_material_save', 'admin_material_adjust'];
// Finanzas es solo del dueño (spec general): ni la tienda ni el taller.
const FINANCE = ['admin_finance', 'admin_expenses', 'admin_expense_save', 'admin_expense_delete', 'admin_finance_export'];
// Contenido web es del dueño y de la tienda (spec general); el taller no.
const CONTENT = ['admin_content', 'admin_content_history', 'admin_content_save', 'admin_content_save_section', 'admin_content_publish', 'admin_content_revert'];
// Ajustes y equipo es solo del dueño (spec general: «Solo el Dueño cambia roles … y ve Finanzas/Ajustes»).
const SETTINGS = ['admin_settings', 'admin_settings_save', 'admin_settings_company_save', 'admin_team', 'admin_team_set_role',
  'admin_team_set_active', 'admin_invite_create', 'admin_invite_revoke'];

// Customs, bloque 3 (presupuesto y enlaces de pago de la señal): dueño y tienda, como el resto de customs.
const CUSTOMS_B3 = ['admin_crm_quote_company', 'admin_crm_payment_links', 'admin_crm_payment_link_save', 'admin_crm_payment_link_deactivate'];
// Correos a segmentos (borradores, solo vista previa): dueño y tienda, como Clientes.
const CAMPAIGNS = ['admin_campaign_audience', 'admin_campaigns', 'admin_campaign', 'admin_campaign_save', 'admin_campaign_delete'];

describe('permisos de las funciones admin_*', () => {
  it('encuentra todas las funciones del panel', () => {
    const names = fns.map((f) => f.name);
    for (const n of ['admin_crm_customers', 'admin_crm_customer', 'admin_crm_customs', 'admin_crm_custom', 'admin_crm_customer_save',
      'admin_crm_customer_note', 'admin_crm_customer_forget', 'admin_crm_custom_create', 'admin_crm_custom_move',
      'admin_crm_custom_note', 'admin_crm_custom_save', 'admin_orders', 'admin_order', 'admin_order_set_status',
      'admin_orders_mark_shipped', 'admin_order_tracking', 'admin_order_note', 'admin_order_refund_request',
      'admin_order_refund_record', 'admin_orders_export',
      // Market y Pieza (20261216130000_panel_market.sql)
      'admin_market', 'admin_product', 'admin_product_save', 'admin_product_publish', 'admin_product_unpublish', 'admin_variant_save',
      'admin_stock_adjust', 'admin_product_image_add', 'admin_product_image_remove', 'admin_product_image_reorder',
      // Colecciones y drops + ventas del Inicio (20261216140000_panel_drops.sql)
      'admin_drops', 'admin_drop', 'admin_drop_save', 'admin_drop_archive', 'admin_drop_keys_generate', 'admin_drop_key_batch_revoke',
      'admin_drop_notice_save', 'admin_waitlist_export', 'admin_home_sales', 'admin_waitlist_remove',
      // Taller (20261217090000_panel_taller.sql)
      ...WORKSHOP,
      // Finanzas (20261218090000_panel_finanzas.sql)
      ...FINANCE,
      // Contenido web (20261218100000_panel_contenido.sql)
      ...CONTENT,
      // Ajustes y equipo (20261219090000_panel_ajustes.sql)
      ...SETTINGS,
      // Customs, bloque 3: presupuesto y enlaces de pago (20261219100000_panel_customs_pagos.sql)
      ...CUSTOMS_B3,
      // Correos a segmentos (20261219110000_panel_campanas.sql)
      ...CAMPAIGNS]) expect(names).toContain(n);
  });

  // Lo único que el taller puede usar: ver pedidos y su Taller (spec general, «Roles»). Si llega otra, añádela aquí a propósito.
  const TALLER = ['admin_orders', 'admin_order', ...WORKSHOP];

  const personas: [string, () => string | null, string][] = [
    ['taller con segundo factor', () => ids.workshop!, 'aal2'],
    ['dueño sin segundo factor', () => ids.owner!, 'aal1'],
    ['staff inactivo', () => ids.inactive!, 'aal2'],
    ['usuario autenticado que no es del equipo', () => ids.stranger!, 'aal2'],
    ['sesión sin usuario', () => null, 'aal2'],
  ];
  for (const [who, user, aal] of personas) {
    it(`${who}: todas fallan con forbidden`, async () => {
      for (const f of fns) {
        if (who.startsWith('taller') && TALLER.includes(f.name)) continue;
        await expect(asUser(db, user(), `select ${f.call}`, [], aal), f.name).rejects.toThrow(/forbidden/);
      }
    });
  }

  it('taller: ve pedidos y usa su Taller, y nada más', async () => {
    for (const n of TALLER) {
      const f = fns.find((x) => x.name === n)!;
      // Con argumentos nulos, las escrituras fallan por datos (invalid_*), nunca por permiso.
      const r = await asUser(db, ids.workshop!, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
      expect(r, n).not.toMatch(/forbidden|permission denied/);
    }
  });

  it('registrar un reembolso es solo del dueño; pedirlo, también de la tienda', async () => {
    await expect(asUser(db, ids.shop!, `select public.admin_order_refund_record($1::uuid, 100, 're_x')`, [randomUUID()])).rejects.toThrow(/forbidden/);
    await expect(asUser(db, ids.owner!, `select public.admin_order_refund_record($1::uuid, 100, 're_x')`, [randomUUID()])).rejects.toThrow(/unknown_order/);
    // También apuntar uno «en curso» o fallido: solo el dueño.
    for (const st of ['pending', 'failed']) {
      for (const who of [ids.shop!, ids.workshop!]) {
        await expect(asUser(db, who, `select public.admin_order_refund_record($1::uuid, 100, 're_x', $2)`, [randomUUID(), st])).rejects.toThrow(/forbidden/);
      }
      await expect(asUser(db, ids.owner!, `select public.admin_order_refund_record($1::uuid, 100, 're_x', $2)`, [randomUUID(), st])).rejects.toThrow(/unknown_order/);
    }
    await expect(asUser(db, ids.shop!, `select public.admin_order_refund_request($1::uuid, null)`, [randomUUID()])).rejects.toThrow(/unknown_order/);
  });

  it('tienda: ninguna función del Taller', async () => {
    for (const n of WORKSHOP) {
      const f = fns.find((x) => x.name === n)!;
      await expect(asUser(db, ids.shop!, `select ${f.call}`), n).rejects.toThrow(/forbidden/);
    }
  });

  it('tienda: ninguna función de Finanzas', async () => {
    for (const n of FINANCE) {
      const f = fns.find((x) => x.name === n)!;
      await expect(asUser(db, ids.shop!, `select ${f.call}`), n).rejects.toThrow(/forbidden/);
    }
  });

  it('dueño: Finanzas sí (con argumentos nulos falla por datos, nunca por permiso)', async () => {
    for (const n of FINANCE) {
      const f = fns.find((x) => x.name === n)!;
      const r = await asUser(db, ids.owner!, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
      expect(r, n).not.toMatch(/forbidden|permission denied/);
    }
  });

  it('dueño y tienda: Contenido web sí (con argumentos nulos falla por datos, nunca por permiso)', async () => {
    for (const who of [ids.owner!, ids.shop!]) {
      for (const n of CONTENT) {
        const f = fns.find((x) => x.name === n)!;
        const r = await asUser(db, who, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
        expect(r, n).not.toMatch(/forbidden|permission denied/);
      }
    }
  });

  it('taller: ninguna función de Contenido web', async () => {
    for (const n of CONTENT) {
      const f = fns.find((x) => x.name === n)!;
      await expect(asUser(db, ids.workshop!, `select ${f.call}`), n).rejects.toThrow(/forbidden/);
    }
  });

  it('tienda: ninguna función de Ajustes y equipo', async () => {
    for (const n of SETTINGS) {
      const f = fns.find((x) => x.name === n)!;
      await expect(asUser(db, ids.shop!, `select ${f.call}`), n).rejects.toThrow(/forbidden/);
    }
  });

  it('dueño: Ajustes y equipo sí (con argumentos nulos falla por datos, nunca por permiso)', async () => {
    for (const n of SETTINGS) {
      const f = fns.find((x) => x.name === n)!;
      const r = await asUser(db, ids.owner!, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
      expect(r, n).not.toMatch(/forbidden|permission denied/);
    }
  });

  it('invitación propia (preguntar y canjear): authenticated sí, anon y service_role no; tarifas de envío: solo anon', async () => {
    const priv = async (fn: string) => (await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon', '${fn}', 'execute') as anon,
      has_function_privilege('authenticated', '${fn}', 'execute') as auth, has_function_privilege('service_role', '${fn}', 'execute') as svc`)).rows[0]!;
    for (const fn of ['public.panel_invite_mine()', 'public.panel_invite_claim()']) expect(await priv(fn), fn).toMatchObject({ anon: false, auth: true });
    expect(await priv('public.shipping_rates_public()')).toEqual({ anon: true, auth: false, svc: false });
  });

  it('textos publicados de la tienda: solo anon (clave pública, como el catálogo); ni authenticated ni service_role', async () => {
    const r = (await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon', 'public.site_texts_published()', 'execute') as anon,
      has_function_privilege('authenticated', 'public.site_texts_published()', 'execute') as auth,
      has_function_privilege('service_role', 'public.site_texts_published()', 'execute') as svc`)).rows[0]!;
    expect(r).toEqual({ anon: true, auth: false, svc: false });
  });

  it('customs, bloque 3: dueño y tienda sí (con argumentos nulos falla por datos, nunca por permiso)', async () => {
    for (const n of CUSTOMS_B3) {
      const f = fns.find((x) => x.name === n)!;
      for (const who of [ids.owner!, ids.shop!]) {
        const r = await asUser(db, who, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
        expect(r, n).not.toMatch(/forbidden|permission denied/);
      }
    }
  });

  it('correos a segmentos: dueño y tienda sí (con argumentos nulos falla por datos, nunca por permiso)', async () => {
    for (const n of CAMPAIGNS) {
      const f = fns.find((x) => x.name === n)!;
      for (const who of [ids.owner!, ids.shop!]) {
        const r = await asUser(db, who, `select ${f.call}`).then(() => 'ok', (e: Error) => e.message);
        expect(r, n).not.toMatch(/forbidden|permission denied/);
      }
    }
  });

  it('anónimo: ni siquiera puede ejecutarlas', async () => {
    for (const f of fns) await expect(as(db, 'anon', `select ${f.call}`), f.name).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', 'select public.admin_whoami()')).rejects.toThrow(/permission denied/);
  });

  it('tienda pública (llaves, lista de espera, checkout): solo service_role', async () => {
    for (const fn of ['drop_key_redeem', 'drop_key_grant_drops', 'waitlist_join', 'waitlist_confirm', 'waitlist_withdraw', 'drops_purge', 'checkout_create',
      'orders_payment_method_from_stripe',
      // Cuenta de acceso de la invitación (Ajustes): la prepara y la limpia el servidor con la clave de servicio.
      'invite_account_set', 'invite_accounts_stale',
      // Cobro y reembolsos de un enlace de pago de un custom: los apunta el webhook con la clave de servicio.
      'customs_payment_from_stripe', 'customs_refund_from_stripe']) {
      const r = (await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon,
        bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as auth, bool_and(has_function_privilege('service_role', p.oid, 'execute')) as svc
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [fn])).rows[0]!;
      expect(r, fn).toEqual({ anon: false, auth: false, svc: true });
    }
  });

  it('borrar datos personales es solo del dueño', async () => {
    await expect(asUser(db, ids.shop!, `select public.admin_crm_customer_forget($1::uuid)`, [randomUUID()])).rejects.toThrow(/forbidden/);
    await expect(asUser(db, ids.owner!, `select public.admin_crm_customer_forget($1::uuid)`, [randomUUID()])).rejects.toThrow(/unknown_customer/);
  });
});

describe('esquema private', () => {
  // Funciones de la tienda que el catálogo público usa a través de vistas y políticas (migración de la tienda).
  const TIENDA = ['drop_open', 'drop_visible', 'held', 'order_summary', 'shipping_cents', 'shipping_zone'];
  // Las políticas de Storage (bucket «productos») la llaman como authenticated: solo dice si quien llama es dueño o tienda con aal2.
  const STORAGE = ['can_manage_catalog'];

  it('ninguna función del panel se puede ejecutar como anon o authenticated', async () => {
    const open = (await db.query<{ name: string }>(`
      select p.proname as name from pg_proc p where p.pronamespace = 'private'::regnamespace
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
      order by 1`)).rows.map((r) => r.name).filter((n) => !TIENDA.includes(n) && !STORAGE.includes(n));
    expect(open).toEqual([]);
  });

  it('can_manage_catalog: authenticated sí, anon no', async () => {
    const ok = (await db.query<{ a: boolean; b: boolean }>(`select has_function_privilege('authenticated', 'private.can_manage_catalog()', 'execute') as a,
      has_function_privilege('anon', 'private.can_manage_catalog()', 'execute') as b`)).rows[0]!;
    expect(ok).toEqual({ a: true, b: false });
  });
});
