/*
 * Ajustes y equipo (14): reglas puras (las mismas que repite la migración
 * 20261219090000_panel_ajustes.sql). Importes en euros en pantalla y en
 * céntimos en la base, con límites; datos de empresa; invitaciones; quién
 * puede cambiar a quién (nunca a sí mismo, nunca dejar sin dueño activo);
 * modo de Stripe sin enseñar la clave; la tabla «Qué ve cada rol» sale de roles.ts.
 */
import { describe, expect, it } from 'vitest';
import { SHIPPING_RATES, shippingCents } from '@/modules/checkout/quote';
import { PAYMENT_METHODS } from '@/modules/payments/stripe';
import { ACCESS, READ_ONLY, REFUNDS } from '@/modules/panel/roles';
import {
  activeChangeError, amountInput, amountText, checkSettings, COMPANY_MAX, DEFAULT_SETTINGS, INVITE_DAYS, INVITE_TEXT, inviteExpiry,
  inviteMessage, inviteStatus, normalizeEmail, normalizeTaxId, paymentMethodLabels, rateTable, ratesFromPublic, readCompany, readInvite, readSettings,
  roleChangeError, roleMatrix, SETTINGS_ERROR_TEXT, SETTINGS_LIMITS, STRIPE_CHIP, stripeMode, type Member,
} from '@/modules/settings/domain';

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe('importes de Envíos y taller', () => {
  it('por defecto, los de siempre: 4,90 € península, gratis desde 100 €, 7,90 € Baleares y 12 €/h', () => {
    expect(DEFAULT_SETTINGS).toEqual({ peninsulaCents: 490, freeFromCents: 10000, balearesCents: 790, workshopRateCents: 1200 });
    expect(DEFAULT_SETTINGS.peninsulaCents).toBe(SHIPPING_RATES.peninsula.priceCents);
    expect(DEFAULT_SETTINGS.freeFromCents).toBe(SHIPPING_RATES.peninsula.freeFromCents);
    expect(DEFAULT_SETTINGS.balearesCents).toBe(SHIPPING_RATES.baleares.priceCents);
  });

  it('se escriben en euros como en el canvas («4,90 €», «100 €», «12 €/h») y se guardan en céntimos', () => {
    expect(amountInput('4,90 €')).toBe(490);
    expect(amountInput('100 €')).toBe(10000);
    expect(amountInput('12 €/h')).toBe(1200);
    expect(amountInput(' 7.9 ')).toBe(790);
    expect(amountInput('1.000')).toBe(100000);
    expect(amountInput('1.000,50 €')).toBe(100050);
    for (const bad of ['', 'gratis', '-1', '4,999', '1e3', '12 €/día']) expect(amountInput(bad), bad).toBeNull();
  });

  it('en pantalla: «4,90 €», «100 €» y la tarifa con «/h»', () => {
    expect(amountText(490)).toBe('4,90 €');
    expect(amountText(10000)).toBe('100 €');
    expect(amountText(1200, true)).toBe('12 €/h');
  });

  it('límites: envíos de 0 a 50 €, gratis desde 10 a 1.000 €, tarifa de 1 a 200 €/h', () => {
    expect(SETTINGS_LIMITS).toEqual({
      peninsulaCents: { min: 0, max: 5000 }, balearesCents: { min: 0, max: 5000 },
      freeFromCents: { min: 1000, max: 100000 }, workshopRateCents: { min: 100, max: 20000 },
    });
    expect(checkSettings(DEFAULT_SETTINGS)).toBeNull();
    expect(checkSettings({ ...DEFAULT_SETTINGS, peninsulaCents: 0, balearesCents: 5000 })).toBeNull();
    expect(checkSettings({ ...DEFAULT_SETTINGS, peninsulaCents: 5001 })).toEqual({ error: 'settings_range', field: 'peninsulaCents' });
    expect(checkSettings({ ...DEFAULT_SETTINGS, freeFromCents: 999 })).toEqual({ error: 'settings_range', field: 'freeFromCents' });
    expect(checkSettings({ ...DEFAULT_SETTINGS, workshopRateCents: 20001 })).toEqual({ error: 'settings_range', field: 'workshopRateCents' });
    expect(checkSettings({ ...DEFAULT_SETTINGS, balearesCents: 1.5 })).toEqual({ error: 'settings_range', field: 'balearesCents' });
  });

  it('el formulario: los cuatro importes o el primero que no se entiende', () => {
    expect(readSettings(form({ peninsula: '5,50 €', gratis: '120', baleares: '8,90', tarifa: '15 €/h' })))
      .toEqual({ ok: true, data: { peninsulaCents: 550, freeFromCents: 12000, balearesCents: 890, workshopRateCents: 1500 } });
    expect(readSettings(form({ peninsula: 'mucho', gratis: '120', baleares: '8,90', tarifa: '15' })))
      .toEqual({ ok: false, error: 'settings_amount', field: 'peninsulaCents' });
    expect(readSettings(form({ peninsula: '4,90', gratis: '120', baleares: '80', tarifa: '15' })))
      .toEqual({ ok: false, error: 'settings_range', field: 'balearesCents' });
  });

  it('la tienda calcula el envío con lo configurado (y sin ajustes, con lo de siempre)', () => {
    const rates = rateTable({ peninsulaCents: 550, freeFromCents: 12000, balearesCents: 890 });
    expect(shippingCents('peninsula', 11999, rates)).toBe(550);
    expect(shippingCents('peninsula', 12000, rates)).toBe(0);
    expect(shippingCents('baleares', 50000, rates)).toBe(890);
    expect(rates.baleares.label).toBe(SHIPPING_RATES.baleares.label);
    expect(rateTable(null)).toEqual(SHIPPING_RATES);
    expect(shippingCents('peninsula', 9999)).toBe(490);
    expect(shippingCents('peninsula', 10000)).toBe(0);
  });
});

describe('lo que la tienda lee de la base (shipping_rates_public)', () => {
  it('los tres importes si son enteros dentro de los límites; cada uno que no lo sea, el de siempre (como private.setting_cents)', () => {
    expect(ratesFromPublic({ peninsula_cents: 550, free_from_cents: 12000, baleares_cents: 890 }))
      .toEqual({ peninsulaCents: 550, freeFromCents: 12000, balearesCents: 890 });
    expect(ratesFromPublic({ peninsula_cents: 0, free_from_cents: 1000, baleares_cents: 5000 }))
      .toEqual({ peninsulaCents: 0, freeFromCents: 1000, balearesCents: 5000 });
    for (const bad of [null, [], 'x']) expect(ratesFromPublic(bad), JSON.stringify(bad)).toBeNull();
    const D = { peninsulaCents: 490, freeFromCents: 10000, balearesCents: 790 };
    expect(ratesFromPublic({ peninsula_cents: 550, free_from_cents: 12000 })).toEqual({ ...D, peninsulaCents: 550, freeFromCents: 12000 });
    expect(ratesFromPublic({ peninsula_cents: 5.5, free_from_cents: 12000, baleares_cents: 890 })).toEqual({ ...D, freeFromCents: 12000, balearesCents: 890 });
    expect(ratesFromPublic({ peninsula_cents: 550, free_from_cents: 0, baleares_cents: 99999 })).toEqual({ ...D, peninsulaCents: 550 });
    expect(ratesFromPublic({ peninsula_cents: '550', free_from_cents: 999999999, baleares_cents: -1 })).toEqual(D);
  });
});

describe('datos de empresa (solo para documentos internos)', () => {
  it('NIF, NIE o CIF sin espacios, puntos ni guiones y en mayúsculas', () => {
    expect(normalizeTaxId(' b-12.345 678 ')).toBe('B12345678');
  });

  it('todo opcional (aún no hay datos: TODO-MATERIAL) y recortado', () => {
    expect(readCompany(form({ razon: '', nif: '', domicilio: '', correo: '' })))
      .toEqual({ ok: true, data: { legalName: '', taxId: '', address: '', email: '' } });
    expect(readCompany(form({ razon: '  Taller   Ejemplo  SL ', nif: '12345678z', domicilio: ' Calle  Uno 1, 28001 Madrid ', correo: ' Hola@Ejemplo.ES ' })))
      .toEqual({ ok: true, data: { legalName: 'Taller Ejemplo SL', taxId: '12345678Z', address: 'Calle Uno 1, 28001 Madrid', email: 'hola@ejemplo.es' } });
  });

  it('formatos: NIF (8 cifras y letra), NIE (X/Y/Z, 7 cifras y letra) o CIF (letra, 7 cifras y control)', () => {
    for (const ok of ['12345678Z', 'X1234567L', 'B12345678', 'Q2826000H']) {
      expect(readCompany(form({ razon: '', nif: ok, domicilio: '', correo: '' })).ok, ok).toBe(true);
    }
    for (const bad of ['1234', '123456789', 'I12345678', 'ABCDEFGHI', '12345678ZZ']) {
      expect(readCompany(form({ razon: '', nif: bad, domicilio: '', correo: '' })), bad).toEqual({ ok: false, error: 'invalid_company', field: 'taxId' });
    }
  });

  it('límites de longitud y correo con pinta de correo', () => {
    expect(COMPANY_MAX).toEqual({ legalName: 120, address: 200, email: 254 });
    expect(readCompany(form({ razon: 'x'.repeat(121), nif: '', domicilio: '', correo: '' }))).toEqual({ ok: false, error: 'invalid_company', field: 'legalName' });
    expect(readCompany(form({ razon: '', nif: '', domicilio: 'x'.repeat(201), correo: '' }))).toEqual({ ok: false, error: 'invalid_company', field: 'address' });
    expect(readCompany(form({ razon: '', nif: '', domicilio: '', correo: 'no-es-correo' }))).toEqual({ ok: false, error: 'invalid_company', field: 'email' });
  });
});

describe('invitaciones (no se manda ningún correo)', () => {
  it('correo normalizado, nombre y rol', () => {
    expect(normalizeEmail('  Ana@Ejemplo.ES ')).toBe('ana@ejemplo.es');
    expect(readInvite(form({ correo: ' Ana@Ejemplo.ES', nombre: '  Ana   P. ', rol: 'tienda' })))
      .toEqual({ ok: true, data: { email: 'ana@ejemplo.es', name: 'Ana P.', role: 'tienda' } });
    expect(readInvite(form({ correo: 'ana', nombre: 'Ana', rol: 'tienda' }))).toEqual({ ok: false, error: 'invalid_invite', field: 'email' });
    expect(readInvite(form({ correo: 'ana@ejemplo.es', nombre: ' ', rol: 'tienda' }))).toEqual({ ok: false, error: 'invalid_invite', field: 'name' });
    expect(readInvite(form({ correo: 'ana@ejemplo.es', nombre: 'x'.repeat(81), rol: 'tienda' }))).toEqual({ ok: false, error: 'invalid_invite', field: 'name' });
    expect(readInvite(form({ correo: 'ana@ejemplo.es', nombre: 'Ana', rol: 'jefe' }))).toEqual({ ok: false, error: 'invalid_invite', field: 'role' });
  });

  it('caduca a los 7 días', () => {
    expect(INVITE_DAYS).toBe(7);
    expect(inviteExpiry(new Date('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-26T10:00:00.000Z');
  });

  it('estado: pendiente, caducada, revocada o aceptada', () => {
    const now = new Date('2026-12-20T10:00:00Z');
    const base = { expires_at: '2026-12-26T10:00:00Z', revoked_at: null, accepted_at: null };
    expect(inviteStatus(base, now)).toBe('pendiente');
    expect(inviteStatus({ ...base, expires_at: '2026-12-20T10:00:00Z' }, now)).toBe('caducada');
    expect(inviteStatus({ ...base, revoked_at: '2026-12-20T09:00:00Z' }, now)).toBe('revocada');
    expect(inviteStatus({ ...base, accepted_at: '2026-12-20T09:00:00Z' }, now)).toBe('aceptada');
  });

  it('el texto para pasárselo a mano: la frase, la dirección completa del acceso y el correo', () => {
    expect(INVITE_TEXT).toBe('Entra en /panel/acceso con este correo y activa el código de app.');
    expect(inviteMessage('ana@ejemplo.es', 'https://soapbrxnd.example/')).toBe(
      'Entra en /panel/acceso con este correo y activa el código de app.\nDirección: https://soapbrxnd.example/panel/acceso\nCorreo: ana@ejemplo.es');
  });
});

describe('equipo: solo el dueño cambia roles, nunca a sí mismo ni deja la tienda sin dueño', () => {
  const m = (id: string, role: Member['role'], active = true): Member => ({ id, name: id, role, active, mfa: true, me: false });
  const team = [m('a', 'dueno'), m('b', 'dueno'), m('c', 'tienda'), m('d', 'taller'), m('x', 'dueno', false)];

  it('cambiar el rol de otra persona, sí', () => {
    expect(roleChangeError(team, 'a', 'c', 'taller')).toBeNull();
    expect(roleChangeError(team, 'a', 'b', 'tienda')).toBeNull();
    expect(roleChangeError(team, 'a', 'x', 'tienda')).toBeNull();
  });

  it('a uno mismo, no (ni el rol ni desactivarse)', () => {
    expect(roleChangeError(team, 'a', 'a', 'tienda')).toBe('self_change');
    expect(activeChangeError(team, 'a', 'a', false)).toBe('self_change');
  });

  it('nunca sin dueño activo: el último no se baja de rol ni se desactiva', () => {
    const one = [m('a', 'dueno'), m('b', 'dueno'), m('c', 'tienda')];
    expect(roleChangeError(one.filter((x) => x.id !== 'a'), 'z', 'b', 'tienda')).toBe('last_owner');
    expect(activeChangeError(one.filter((x) => x.id !== 'a'), 'z', 'b', false)).toBe('last_owner');
    // El último dueño intentando bajarse a sí mismo: «último dueño» (como en la base).
    const alone = [m('a', 'dueno'), m('c', 'tienda'), m('x', 'dueno', false)];
    expect(roleChangeError(alone, 'a', 'a', 'tienda')).toBe('last_owner');
    expect(activeChangeError(alone, 'a', 'a', false)).toBe('last_owner');
    expect(roleChangeError(alone, 'a', 'a', 'dueno')).toBe('self_change');
    expect(activeChangeError(team, 'a', 'b', false)).toBeNull();
    expect(activeChangeError(team, 'a', 'x', true)).toBeNull();
  });

  it('rol desconocido o persona que no está', () => {
    expect(roleChangeError(team, 'a', 'c', 'jefe')).toBe('invalid_role');
    expect(roleChangeError(team, 'a', 'zz', 'tienda')).toBe('unknown_member');
    expect(activeChangeError(team, 'a', 'zz', false)).toBe('unknown_member');
  });
});

describe('cobros · Stripe Checkout (sin enseñar la clave)', () => {
  it('modo según el principio de la clave del servidor', () => {
    expect(stripeMode('sk_test_abc')).toBe('test');
    expect(stripeMode(undefined)).toBe('none');
    expect(stripeMode('  ')).toBe('none');
    expect(stripeMode('sk_live_abc')).toBe('live');
    expect(stripeMode('rk_live_abc')).toBe('live');
    // Restringida de prueba: también es modo test.
    expect(stripeMode('rk_test_abc')).toBe('test');
    expect(stripeMode('pk_test_abc')).toBe('other');
    expect(stripeMode('cualquier-cosa')).toBe('other');
  });

  it('textos del chip y del aviso, sin ningún trozo de clave', () => {
    expect(STRIPE_CHIP.test.label).toBe('Modo test');
    expect(STRIPE_CHIP.none.label).toBe('Sin configurar');
    expect(STRIPE_CHIP.live.alert).toBe('Clave real detectada: el panel no la usa');
    // Otra cosa (una clave pública, un texto suelto): no se sabe qué es; no se dice que «no es de prueba».
    expect(STRIPE_CHIP.other).toMatchObject({ label: 'Clave no reconocida', alert: 'Clave no reconocida: el panel no la usa' });
    for (const c of Object.values(STRIPE_CHIP)) expect(JSON.stringify(c)).not.toMatch(/sk_|rk_/);
  });

  it('métodos: los del checkout (Tarjeta y Link, PayPal) y nunca Bizum', () => {
    expect(paymentMethodLabels(PAYMENT_METHODS)).toEqual(['Tarjeta y Link', 'PayPal']);
    expect(paymentMethodLabels(['card'])).toEqual(['Tarjeta']);
    expect(paymentMethodLabels(['card', 'bizum' as never])).toEqual(['Tarjeta']);
    expect(JSON.stringify(paymentMethodLabels(PAYMENT_METHODS))).not.toMatch(/bizum/i);
  });
});

describe('«Qué ve cada rol» sale de roles.ts (fuente única)', () => {
  it('filas del canvas con lo que dice la spec (Tienda no ve el Taller)', () => {
    expect(roleMatrix()).toEqual([
      { label: 'Pedidos, Market, drops', cells: { dueno: 'Sí', tienda: 'Sí', taller: 'Ver' } },
      { label: 'Clientes y customs', cells: { dueno: 'Sí', tienda: 'Sí', taller: '—' } },
      { label: 'Taller', cells: { dueno: 'Sí', tienda: '—', taller: 'Sí' } },
      { label: 'Reembolsos', cells: { dueno: 'Sí', tienda: 'Pedir', taller: '—' } },
      { label: 'Finanzas y ajustes', cells: { dueno: 'Sí', tienda: '—', taller: '—' } },
    ]);
  });

  it('cambia si cambia roles.ts: no está copiada a mano', () => {
    expect(READ_ONLY).toEqual({ pedidos: ['taller'] });
    expect(REFUNDS).toEqual({ dueno: 'hace', tienda: 'pide', taller: null });
    const custom = roleMatrix({ ...ACCESS, taller: ['dueno', 'tienda', 'taller'] }, { pedidos: ['taller'], taller: ['tienda'] });
    expect(custom.find((r) => r.label === 'Taller')!.cells).toEqual({ dueno: 'Sí', tienda: 'Ver', taller: 'Sí' });
  });
});

describe('errores de la base de Ajustes → código corto para la URL', () => {
  it('todos los que lanza la migración, cada uno con su texto (y los de los formularios)', async () => {
    const { readFileSync } = await import('node:fs');
    const { errorCode } = await import('@/modules/crm/errors');
    const sql = readFileSync(new URL('../../supabase/migrations/20261219090000_panel_ajustes.sql', import.meta.url), 'utf8');
    const codes = [...new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]!))].filter((c) => !['forbidden', 'no_invite', 'account_mismatch'].includes(c)); // account_mismatch: solo el servidor (clave de servicio), no llega a ningún aviso
    expect(codes.sort()).toEqual(['already_staff', 'invalid_company', 'invalid_invite', 'invalid_role', 'invite_closed', 'invite_exists', 'last_owner',
      'self_change', 'settings_range', 'unknown_invite', 'unknown_member']);
    for (const c of codes) expect(errorCode(c), c).toBe(c);
    expect(Object.keys(SETTINGS_ERROR_TEXT).sort()).toEqual([...codes, 'settings_amount'].sort());
  });
});
