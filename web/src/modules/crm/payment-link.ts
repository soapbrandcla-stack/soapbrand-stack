/*
 * Enlace de pago de un custom (Stripe Payment Link, SOLO modo test): la señal o,
 * si ya está cobrada, el pendiente. Uno por importe: si hay uno vigente para ese
 * importe, se reutiliza. No se manda ningún correo: el panel enseña el enlace
 * para copiarlo. Lo cobrado lo apunta el webhook con el importe que dice Stripe.
 * Las dependencias entran por parámetro para probarlo sin red.
 */
import type Stripe from 'stripe';
import { isStripeTestKey } from '@/modules/orders/domain';
import { PAYMENT_METHODS } from '@/modules/payments/stripe';
import type { Role } from '@/modules/panel/roles';
import { customCode, type CustomSummary } from './domain';
import { errorCode } from './errors';

export type PaymentKind = 'senal' | 'final';
export type PaymentDue = { kind: PaymentKind; amountCents: number };

/** Lo que devuelve admin_crm_payment_links por cada enlace (nombres de quien lo creó o desactivó). */
export type PaymentLinkRow = {
  id: string; kind: PaymentKind; amount_cents: number; url: string; stripe_link_id: string; active: boolean;
  created_at: string; created_by: string | null; deactivated_at: string | null; deactivated_by: string | null;
  paid_at: string | null; paid_cents: number | null;
  /** Lo reembolsado de ese cobro según Stripe (reembolsos hechos en el Dashboard de Stripe). */
  refunded_cents: number;
  /** Divisa e importe (unidad mínima) de la sesión de Stripe; paid_cents es el importe en euros. */
  paid_currency?: string | null; paid_amount?: number | null;
  /** Cobro a revisar a mano: 'divisa' = sin importe en euros (no se apuntó la señal ni la fase); 'fase' = apuntado, sin mover de fase. */
  review?: 'divisa' | 'fase' | null;
};

/** Importe en otra divisa, para leerlo («USD 780.00»), como private.money_text. */
export function moneyText(currency: string | null | undefined, amount: number | null | undefined): string {
  if (amount == null) return '—';
  const cur = (currency ?? '?').toUpperCase();
  const zeroDecimal = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
  return `${cur} ${zeroDecimal.includes(cur) ? String(amount) : (amount / 100).toFixed(2)}`;
}

export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = { senal: 'Señal', final: 'Pago final' };

/** Stripe no cobra menos de 0,50 € en euros. */
export const STRIPE_MIN_CENTS = 50;

type DueInput = Pick<CustomSummary, 'stage' | 'quote_cents' | 'deposit_cents' | 'deposit_paid_at' | 'paid_at'>;

/** Qué toca cobrar: la señal (la pactada o la mitad) o, con la señal cobrada, el pendiente. Mismo cálculo que private.custom_due. */
export function paymentDue(c: DueInput): PaymentDue | null {
  if (c.quote_cents == null || c.quote_cents <= 0 || c.stage === 'perdido' || c.stage === 'cobrado' || c.paid_at) return null;
  const deposit = c.deposit_cents ?? Math.round(c.quote_cents / 2);
  const due: PaymentDue = c.deposit_paid_at ? { kind: 'final', amountCents: c.quote_cents - deposit } : { kind: 'senal', amountCents: deposit };
  return due.amountCents >= STRIPE_MIN_CENTS ? due : null;
}

/** Parámetros del Payment Link: solo el código del encargo (sin datos del cliente), un solo pago y sin Bizum. */
export function paymentLinkParams(c: Pick<CustomSummary, 'id' | 'number'>, due: PaymentDue): Stripe.PaymentLinkCreateParams & {
  line_items: Stripe.PaymentLinkCreateParams.LineItem[];
} {
  const code = customCode(c.number);
  const metadata = { custom_id: c.id, kind: due.kind, custom: code, origin: 'panel_custom' };
  return {
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: due.amountCents, product_data: { name: `${PAYMENT_KIND_LABEL[due.kind]} · ${code}` } } }],
    payment_method_types: [...PAYMENT_METHODS],
    restrictions: { completed_sessions: { limit: 1 } },
    metadata,
    payment_intent_data: { metadata },
    inactive_message: 'Este enlace de pago ya no está activo. Escríbenos y te mandamos uno nuevo.',
    after_completion: { type: 'hosted_confirmation', hosted_confirmation: { custom_message: `Pago recibido. Lo apuntamos en tu encargo ${code}.` } },
  };
}

/** Misma petición, misma clave: un reintento tras un fallo de red no crea un segundo enlace. */
export const linkIdempotencyKey = (customId: string, due: PaymentDue, attempt: number) => `custom-link:${customId}:${due.kind}:${due.amountCents}:${attempt}`;

/** Enlace vigente (activo y sin pagar) del mismo tipo e importe. */
export function reusableLink(links: PaymentLinkRow[], due: PaymentDue): PaymentLinkRow | null {
  return links.find((l) => l.active && !l.paid_at && l.kind === due.kind && l.amount_cents === due.amountCents) ?? null;
}

export type StripeLinks = {
  paymentLinks: {
    create(params: Stripe.PaymentLinkCreateParams, options: { idempotencyKey: string }): Promise<{ id: string; url: string }>;
    update(id: string, params: { active: boolean }): Promise<{ id: string; active?: boolean }>;
  };
};

export type LinkError = 'forbidden' | 'stripe_missing' | 'stripe_live' | 'nothing_due' | 'stripe_error' | 'record_error' | 'link_inactive' | string;
type Deps = {
  role: Role;
  key: string | undefined;
  stripe: (key: string) => StripeLinks;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  log?: (message: string) => void;
};

const CAN: Role[] = ['dueno', 'tienda'];

/** Antes de tocar Stripe: rol, y clave de prueba (sk_test_). Nunca se imprime la clave. */
function gate(deps: Deps): { ok: false; error: LinkError } | null {
  if (!CAN.includes(deps.role)) return { ok: false, error: 'forbidden' };
  if (!deps.key) return { ok: false, error: 'stripe_missing' };
  if (!isStripeTestKey(deps.key)) return { ok: false, error: 'stripe_live' };
  return null;
}

const stripeFail = (e: unknown) => { const x = e as { type?: string; code?: string }; return `${x.type ?? 'error'}${x.code ? `/${x.code}` : ''}`; };

export async function createPaymentLink(c: Pick<CustomSummary, 'id' | 'number'> & DueInput, deps: Deps & { links: PaymentLinkRow[] }):
  Promise<{ ok: true; reused: boolean; link: PaymentLinkRow } | { ok: false; error: LinkError }> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (!CAN.includes(deps.role)) return { ok: false, error: 'forbidden' };
  const due = paymentDue(c);
  if (!due) return { ok: false, error: 'nothing_due' };
  const existing = reusableLink(deps.links, due);
  if (existing) return { ok: true, reused: true, link: existing };
  const denied = gate(deps);
  if (denied) return denied;
  const attempt = deps.links.filter((l) => l.kind === due.kind && l.amount_cents === due.amountCents).length;
  let made: { id: string; url: string };
  try {
    made = await deps.stripe(deps.key!).paymentLinks.create(paymentLinkParams(c, due), { idempotencyKey: linkIdempotencyKey(c.id, due, attempt) });
  } catch (e) {
    log(`panel: enlace de pago rechazado por Stripe (${stripeFail(e)})`);
    return { ok: false, error: 'stripe_error' };
  }
  try {
    const saved = await deps.rpc('admin_crm_payment_link_save', { p_custom: c.id, p_kind: due.kind, p_amount: due.amountCents, p_stripe_id: made.id, p_url: made.url });
    const r = saved as { status: string; link: PaymentLinkRow };
    return { ok: true, reused: r.status === 'existing', link: r.link };
  } catch (e) {
    // Stripe ya lo tiene: reintentar usa la misma clave de idempotencia y guarda el mismo enlace.
    const code = errorCode((e as Error).message);
    log(`panel: enlace de pago ${made.id} creado en Stripe pero sin guardar (${code})`);
    return { ok: false, error: code === 'error' ? 'record_error' : code };
  }
}

export async function deactivatePaymentLink(link: PaymentLinkRow, deps: Deps): Promise<{ ok: true } | { ok: false; error: LinkError }> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (!CAN.includes(deps.role)) return { ok: false, error: 'forbidden' };
  if (!link.active || link.paid_at) return { ok: false, error: 'link_inactive' };
  const denied = gate(deps);
  if (denied) return denied;
  try {
    await deps.stripe(deps.key!).paymentLinks.update(link.stripe_link_id, { active: false });
  } catch (e) {
    log(`panel: Stripe no ha desactivado el enlace ${link.stripe_link_id} (${stripeFail(e)})`);
    return { ok: false, error: 'stripe_error' };
  }
  try {
    await deps.rpc('admin_crm_payment_link_deactivate', { p_id: link.id });
  } catch (e) {
    const code = errorCode((e as Error).message);
    log(`panel: enlace ${link.stripe_link_id} desactivado en Stripe pero no en la base (${code})`);
    return { ok: false, error: code === 'error' ? 'record_error' : code };
  }
  return { ok: true };
}

/** Errores de crear o desactivar un enlace → código de la URL (?error=…). stripe_missing es un aviso. */
export const LINK_URL_ERROR: Record<string, string> = {
  stripe_live: 'enlace_live', stripe_error: 'enlace_stripe', record_error: 'enlace_guardar', link_inactive: 'enlace_inactivo',
};

/** Textos del panel: dinero, claros y sin bromas. */
export const PAYMENT_LINK_ERROR_TEXT: Record<string, string> = {
  nothing_due: 'No hay nada que cobrar por enlace: falta el precio, ya está cobrado o el importe es menor de 0,50 €.',
  amount_mismatch: 'El importe a cobrar ha cambiado mientras tanto. Recarga la ficha y vuelve a pulsar «Enviar enlace de pago».',
  invalid_link: 'Stripe ha devuelto un enlace que no se entiende. No se ha guardado nada.',
  unknown_link: 'Ese enlace de pago no existe.',
  enlace_live: 'El panel solo crea y desactiva enlaces de pago con la clave de prueba de Stripe (sk_test_). No se ha hecho nada.',
  enlace_stripe: 'Stripe no ha respondido bien. No se ha cambiado nada: inténtalo otra vez en un momento.',
  enlace_guardar: 'Stripe tiene el enlace pero no se ha podido guardar en el encargo. Vuelve a pulsar el botón: saldrá el mismo enlace.',
  enlace_inactivo: 'Ese enlace ya no está activo (desactivado o pagado).',
};

export const PAYMENT_LINK_AVISO_TEXT: Record<string, string> = {
  enlace_creado: 'Enlace de pago creado en Stripe (modo prueba). No se ha enviado ningún correo: cópialo y pásaselo al cliente.',
  enlace_existente: 'Ya había un enlace vigente para este importe: es el mismo de antes. No se ha creado otro.',
  enlace_desactivado: 'Enlace desactivado: ya no se puede pagar con él.',
  sin_stripe: 'Stripe no está configurado: no se ha creado ningún enlace.',
};
