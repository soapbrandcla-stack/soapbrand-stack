/*
 * Ajustes y equipo (14): reglas puras, probadas en tests/unit/settings.test.ts
 * y repetidas en la base (20261219090000_panel_ajustes.sql), que es quien manda.
 *   - Envíos y tarifa de taller: euros en pantalla, céntimos en la base, con límites.
 *   - Datos de empresa: solo para documentos internos; nunca salen en la tienda.
 *   - Invitaciones: no se manda ningún correo; el panel enseña el texto para pasarlo a mano.
 *   - Equipo: nadie se cambia el rol ni se desactiva a sí mismo y nunca queda la
 *     tienda sin un dueño activo.
 *   - Cobros: el modo de Stripe se deduce del principio de la clave del servidor
 *     y nunca se enseña la clave ni un trozo.
 *   - «Qué ve cada rol» se genera desde roles.ts (ACCESS, READ_ONLY, REFUNDS).
 */
import { EMAIL_RE } from '@/lib/email';
import { formatEuros, type Cents } from '@/lib/money';
import { SHIPPING_RATES, type ShippingRates } from '@/modules/checkout/quote';
import { euroInput } from '@/modules/crm/forms';
import { WORKSHOP_RATE_CENTS } from '@/modules/finance/margin';
import { ACCESS, READ_ONLY, REFUNDS, type Role, type Section } from '@/modules/panel/roles';

export const ROLES: readonly Role[] = ['dueno', 'tienda', 'taller'];

/** Errores de Ajustes (los de la base y los de los formularios) → texto para el aviso. */
export const SETTINGS_ERROR_TEXT: Record<string, string> = {
  settings_amount: 'Ese importe no se entiende. Escribe euros, por ejemplo 4,90.',
  settings_range: 'Fuera de límites: envíos de 0 a 50 €, «Gratis desde» de 10 a 1.000 € y tarifa de taller de 1 a 200 €/h. No se ha guardado nada.',
  invalid_company: 'Revisa los datos de empresa: NIF, NIE o CIF de 9 caracteres, un correo con pinta de correo y textos más cortos.',
  invalid_role: 'Ese rol no existe.',
  unknown_member: 'Esa persona no está en el equipo.',
  self_change: 'No puedes cambiarte el rol ni desactivarte a ti mismo. Que lo haga otro dueño.',
  last_owner: 'Es el último dueño activo: no se puede bajar de rol ni desactivar. Nombra antes a otro dueño.',
  invalid_invite: 'Revisa la invitación: un correo con pinta de correo, el nombre (hasta 80 caracteres) y el rol.',
  already_staff: 'Ese correo ya es del equipo. Si está desactivado, reactívalo desde su fila.',
  invite_exists: 'Ya hay una invitación pendiente para ese correo. Revócala antes de crear otra.',
  unknown_invite: 'Esa invitación no existe.',
  invite_closed: 'Esa invitación ya estaba revocada o aceptada.',
};

// --------------------------------------------------------------------------- envíos y tarifa
export type ShopSettings = { peninsulaCents: Cents; freeFromCents: Cents; balearesCents: Cents; workshopRateCents: Cents };
export type SettingsField = keyof ShopSettings;

/** Los importes de siempre (quote.ts y finance/margin.ts): sin ajustes guardados, mandan estos. */
export const DEFAULT_SETTINGS: ShopSettings = {
  peninsulaCents: SHIPPING_RATES.peninsula.priceCents,
  freeFromCents: SHIPPING_RATES.peninsula.freeFromCents ?? 10000,
  balearesCents: SHIPPING_RATES.baleares.priceCents,
  workshopRateCents: WORKSHOP_RATE_CENTS,
};

/**
 * Límites (céntimos), los mismos en SQL: envíos de 0 a 50 € (0 = gratis), «gratis
 * desde» de 10 a 1.000 €, tarifa de taller de 1 a 200 €/h. Fuera de eso casi
 * seguro es un error al teclear (un cero de más o de menos).
 */
export const SETTINGS_LIMITS: Record<SettingsField, { min: Cents; max: Cents }> = {
  peninsulaCents: { min: 0, max: 5000 },
  freeFromCents: { min: 1000, max: 100000 },
  balearesCents: { min: 0, max: 5000 },
  workshopRateCents: { min: 100, max: 20000 },
};

export const SETTINGS_FIELDS: { field: SettingsField; name: string; label: string; perHour?: boolean }[] = [
  { field: 'peninsulaCents', name: 'peninsula', label: 'Península' },
  { field: 'freeFromCents', name: 'gratis', label: 'Gratis desde' },
  { field: 'balearesCents', name: 'baleares', label: 'Baleares' },
  { field: 'workshopRateCents', name: 'tarifa', label: 'Tarifa de taller', perHour: true },
];

/** «4,90 €», «100 €», «12 €/h», «1.000» → céntimos; null si no se entiende. */
export function amountInput(raw: string): Cents | null {
  return euroInput(raw.replace(/\/\s*h\s*$/i, ''));
}

/** 490 → «4,90 €»; con perHour, «12 €/h». */
export const amountText = (cents: Cents, perHour = false) => formatEuros(cents) + (perHour ? '/h' : '');

export type SettingsError = 'settings_amount' | 'settings_range';

export function checkSettings(s: ShopSettings): { error: 'settings_range'; field: SettingsField } | null {
  for (const { field } of SETTINGS_FIELDS) {
    const v = s[field], { min, max } = SETTINGS_LIMITS[field];
    if (!Number.isSafeInteger(v) || v < min || v > max) return { error: 'settings_range', field };
  }
  return null;
}

export function readSettings(f: FormData): { ok: true; data: ShopSettings } | { ok: false; error: SettingsError; field: SettingsField } {
  const data = {} as ShopSettings;
  for (const { field, name } of SETTINGS_FIELDS) {
    const v = amountInput(String(f.get(name) ?? ''));
    if (v === null) return { ok: false, error: 'settings_amount', field };
    data[field] = v;
  }
  const bad = checkSettings(data);
  return bad ? { ok: false, ...bad } : { ok: true, data };
}

/** Tarifas de la tienda con lo configurado (sin datos, las de siempre). */
export function rateTable(s: Pick<ShopSettings, 'peninsulaCents' | 'freeFromCents' | 'balearesCents'> | null): ShippingRates {
  if (!s) return SHIPPING_RATES;
  return {
    peninsula: { ...SHIPPING_RATES.peninsula, priceCents: s.peninsulaCents, freeFromCents: s.freeFromCents },
    baleares: { ...SHIPPING_RATES.baleares, priceCents: s.balearesCents },
  };
}

/**
 * Lo que devuelve shipping_rates_public, comprobado: cada importe, si es un entero
 * dentro de los límites; si no, el de siempre (igual que private.setting_cents en
 * SQL, que es quien decide lo que se cobra). Sin objeto, nada.
 */
export function ratesFromPublic(data: unknown): Pick<ShopSettings, 'peninsulaCents' | 'freeFromCents' | 'balearesCents'> | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  return {
    peninsulaCents: settingOrDefault('peninsulaCents', d.peninsula_cents),
    freeFromCents: settingOrDefault('freeFromCents', d.free_from_cents),
    balearesCents: settingOrDefault('balearesCents', d.baleares_cents),
  };
}

/** Un importe leído (céntimos enteros dentro de los límites) o, si no vale, el de siempre. */
export function settingOrDefault(field: SettingsField, v: unknown): Cents {
  const { min, max } = SETTINGS_LIMITS[field];
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : DEFAULT_SETTINGS[field];
}

// --------------------------------------------------------------------------- datos de empresa
export type Company = { legalName: string; taxId: string; address: string; email: string };
export const EMPTY_COMPANY: Company = { legalName: '', taxId: '', address: '', email: '' };
export const COMPANY_MAX = { legalName: 120, address: 200, email: 254 } as const;

/** NIF (8 cifras y letra), NIE (X/Y/Z, 7 cifras y letra) o CIF (letra de sociedad, 7 cifras y control). Solo el formato. */
export const TAX_ID_RE = /^(\d{8}[A-Z]|[XYZ]\d{7}[A-Z]|[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J])$/;

export const normalizeTaxId = (raw: string) => raw.toUpperCase().replace(/[\s.-]/g, '');
const line = (raw: unknown) => String(raw ?? '').replace(/\s+/g, ' ').trim();

export function readCompany(f: FormData): { ok: true; data: Company } | { ok: false; error: 'invalid_company'; field: keyof Company } {
  const data: Company = {
    legalName: line(f.get('razon')), taxId: normalizeTaxId(String(f.get('nif') ?? '')),
    address: line(f.get('domicilio')), email: normalizeEmail(String(f.get('correo') ?? '')),
  };
  if (data.legalName.length > COMPANY_MAX.legalName) return { ok: false, error: 'invalid_company', field: 'legalName' };
  if (data.taxId && !TAX_ID_RE.test(data.taxId)) return { ok: false, error: 'invalid_company', field: 'taxId' };
  if (data.address.length > COMPANY_MAX.address) return { ok: false, error: 'invalid_company', field: 'address' };
  if (data.email && (data.email.length > COMPANY_MAX.email || !EMAIL_RE.test(data.email))) return { ok: false, error: 'invalid_company', field: 'email' };
  return { ok: true, data };
}

// --------------------------------------------------------------------------- invitaciones
export const INVITE_DAYS = 7;
export const INVITE_TEXT = 'Entra en /panel/acceso con este correo y activa el código de app.';
export type Invite = { email: string; name: string; role: Role };
export type InviteRow = Invite & {
  id: string; created_at: string; expires_at: string; revoked_at: string | null; accepted_at: string | null; invited_by: string | null;
};
export type InviteStatus = 'pendiente' | 'caducada' | 'revocada' | 'aceptada';

export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();

export function readInvite(f: FormData): { ok: true; data: Invite } | { ok: false; error: 'invalid_invite'; field: keyof Invite } {
  const email = normalizeEmail(String(f.get('correo') ?? ''));
  const name = line(f.get('nombre'));
  const role = String(f.get('rol') ?? '') as Role;
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, error: 'invalid_invite', field: 'email' };
  if (name.length < 1 || name.length > 80) return { ok: false, error: 'invalid_invite', field: 'name' };
  if (!ROLES.includes(role)) return { ok: false, error: 'invalid_invite', field: 'role' };
  return { ok: true, data: { email, name, role } };
}

export const inviteExpiry = (now: Date) => new Date(now.getTime() + INVITE_DAYS * 86_400_000);

export function inviteStatus(i: Pick<InviteRow, 'expires_at' | 'revoked_at' | 'accepted_at'>, now: Date = new Date()): InviteStatus {
  if (i.accepted_at) return 'aceptada';
  if (i.revoked_at) return 'revocada';
  return Date.parse(i.expires_at) > now.getTime() ? 'pendiente' : 'caducada';
}

/** Lo que el dueño le pasa a mano a quien invita (no se manda ningún correo). */
export function inviteMessage(email: string, site: string): string {
  return `${INVITE_TEXT}\nDirección: ${site.replace(/\/+$/, '')}/panel/acceso\nCorreo: ${email}`;
}

// --------------------------------------------------------------------------- equipo
export type Member = { id: string; name: string; role: Role; active: boolean; mfa: boolean; me: boolean };
export type TeamError = 'self_change' | 'last_owner' | 'unknown_member' | 'invalid_role';

const activeOwners = (team: Member[]) => team.filter((m) => m.role === 'dueno' && m.active).length;

/**
 * ¿Puede quien actúa (ya comprobado que es dueño) dar ese rol a esa persona?
 * Mismo orden que la base: primero «último dueño», luego «a ti mismo».
 */
export function roleChangeError(team: Member[], actor: string, target: string, role: string): TeamError | null {
  if (!ROLES.includes(role as Role)) return 'invalid_role';
  const t = team.find((m) => m.id === target);
  if (!t) return 'unknown_member';
  if (t.role === 'dueno' && t.active && role !== 'dueno' && activeOwners(team) <= 1) return 'last_owner';
  if (target === actor) return 'self_change';
  return null;
}

/** ¿Puede desactivar o reactivar a esa persona? */
export function activeChangeError(team: Member[], actor: string, target: string, active: boolean): TeamError | null {
  const t = team.find((m) => m.id === target);
  if (!t) return 'unknown_member';
  if (!active && t.role === 'dueno' && t.active && activeOwners(team) <= 1) return 'last_owner';
  if (target === actor) return 'self_change';
  return null;
}

// --------------------------------------------------------------------------- cobros
export type StripeMode = 'test' | 'none' | 'live' | 'other';

/** Solo el principio de la clave decide; la clave nunca sale de aquí. */
export function stripeMode(key: string | undefined): StripeMode {
  const k = (key ?? '').trim();
  if (!k) return 'none';
  if (k.startsWith('sk_test_') || k.startsWith('rk_test_')) return 'test'; // rk_test_: restringida, también de prueba
  if (k.startsWith('sk_live_') || k.startsWith('rk_live_')) return 'live';
  return 'other';
}

export const STRIPE_CHIP: Record<StripeMode, { label: string; tone: 'warn' | 'hot' | 'plain'; alert?: string }> = {
  test: { label: 'Modo test', tone: 'warn' },
  none: { label: 'Sin configurar', tone: 'plain' },
  live: { label: 'Clave real', tone: 'hot', alert: 'Clave real detectada: el panel no la usa' },
  other: { label: 'Clave no reconocida', tone: 'hot', alert: 'Clave no reconocida: el panel no la usa' },
};

/** Métodos del checkout (PAYMENT_METHODS) con el nombre del canvas. Solo los conocidos: nunca Bizum. */
export function paymentMethodLabels(methods: readonly string[]): string[] {
  const out: string[] = [];
  const card = methods.includes('card'), link = methods.includes('link');
  if (card || link) out.push(card && link ? 'Tarjeta y Link' : card ? 'Tarjeta' : 'Link');
  if (methods.includes('paypal')) out.push('PayPal');
  return out;
}

// --------------------------------------------------------------------------- qué ve cada rol
export type Cell = 'Sí' | 'Ver' | 'Pedir' | '—';
type MatrixRow = { label: string; sections: Section[] } | { label: string; refunds: true };

/** Filas del canvas. «Contenido web» no está en el canvas (ver la spec del panel). */
const MATRIX_ROWS: MatrixRow[] = [
  { label: 'Pedidos, Market, drops', sections: ['pedidos', 'market', 'colecciones'] },
  { label: 'Clientes y customs', sections: ['clientes', 'customs'] },
  { label: 'Taller', sections: ['taller'] },
  { label: 'Reembolsos', refunds: true },
  { label: 'Finanzas y ajustes', sections: ['finanzas', 'ajustes'] },
];

/** «Sí» si ve y cambia todas; «Ver» si solo ve (todas o parte); «—» si no ve ninguna. */
export function roleMatrix(access: Record<Section, Role[]> = ACCESS, readOnly: Partial<Record<Section, Role[]>> = READ_ONLY,
  refunds: Record<Role, 'hace' | 'pide' | null> = REFUNDS): { label: string; cells: Record<Role, Cell> }[] {
  return MATRIX_ROWS.map((row) => {
    const cells = {} as Record<Role, Cell>;
    for (const r of ROLES) {
      if ('refunds' in row) {
        cells[r] = refunds[r] === 'hace' ? 'Sí' : refunds[r] === 'pide' ? 'Pedir' : '—';
        continue;
      }
      const seen = row.sections.filter((s) => access[s].includes(r));
      const writes = seen.filter((s) => !(readOnly[s] ?? []).includes(r));
      cells[r] = !seen.length ? '—' : writes.length === row.sections.length ? 'Sí' : 'Ver';
    }
    return { label: row.label, cells };
  });
}
