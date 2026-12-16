/*
 * Reembolso por Stripe desde el panel (solo el dueño, solo modo prueba).
 * Primero Stripe y, si Stripe dice que sí, se apunta en la base con
 * admin_order_refund_record (idempotente por id de reembolso). Las
 * dependencias entran por parámetro para probarlo sin red.
 */
import type { Role } from '@/modules/panel/roles';
import { canRefund, isStripeTestKey, refundableCents, refundKey, type OrderDetail } from './domain';

export type StripeLike = {
  refunds: {
    create(params: { payment_intent: string; amount: number }, options: { idempotencyKey: string }): Promise<{ id: string; amount: number; status?: string | null }>;
  };
};

export type RefundError =
  | 'forbidden' | 'stripe_live' | 'not_refundable' | 'no_payment_intent' | 'stripe_error' | 'record_error' | 'refund_pending' | 'amount_changed' | 'refund_retry';
/** pending: Stripe lo ha aceptado pero aún no lo ha hecho (p. ej. PayPal); lo apunta el webhook al confirmarse. */
export type RefundResult = { ok: true; pending: boolean; refundId: string; amountCents: number } | { ok: false; error: RefundError };

export type RefundDeps = {
  role: Role;
  key: string | undefined;
  stripe: (key: string) => StripeLike;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  log?: (message: string) => void;
  /** El importe que vio y confirmó el dueño: si ya no es lo que queda, no se devuelve nada. */
  expectedCents?: number;
};

type Order = Pick<OrderDetail, 'id' | 'status' | 'paid_amount_cents' | 'refunded_cents' | 'stripe_payment_intent' | 'refunds' | 'refund_pending_id' | 'refund_failures'>;

/** Estados de un reembolso de Stripe: solo «succeeded» es dinero devuelto. */
const IN_PROGRESS = ['pending', 'requires_action'];

/** Devuelve todo lo que queda por devolver del pedido. */
export async function executeRefund(order: Order, deps: RefundDeps): Promise<RefundResult> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (!canRefund(deps.role)) return { ok: false, error: 'forbidden' };
  // Nunca una clave de verdad desde el panel (y nunca se imprime la clave).
  if (!isStripeTestKey(deps.key)) return { ok: false, error: 'stripe_live' };
  const amount = refundableCents(order);
  if (amount <= 0) return { ok: false, error: 'not_refundable' };
  // Ya hay uno en curso en Stripe: lo cierra el webhook; no se pide otro.
  if (order.refund_pending_id) return { ok: false, error: 'refund_pending' };
  if (deps.expectedCents !== undefined && deps.expectedCents !== amount) return { ok: false, error: 'amount_changed' };
  if (!order.stripe_payment_intent) return { ok: false, error: 'no_payment_intent' };

  let refund: { id: string; amount: number; status?: string | null };
  try {
    refund = await deps.stripe(deps.key!).refunds.create(
      { payment_intent: order.stripe_payment_intent, amount },
      // Tras un fallo la clave cambia: con la misma, Stripe repetiría la respuesta guardada (el mismo re_… fallido).
      { idempotencyKey: refundKey(order.id, amount, order.refunds.length + (order.refund_failures ?? 0) + 1) },
    );
  } catch (e) {
    const err = e as { type?: string; code?: string };
    log(`panel: reembolso de Stripe rechazado (${err.type ?? 'error'}${err.code ? `/${err.code}` : ''})`);
    return { ok: false, error: 'stripe_error' };
  }
  // Solo «succeeded» se apunta como reembolsado. «pending»/«requires_action» quedan
  // en curso (lo cierra el webhook con refund.updated) y «failed»/«canceled»,
  // para revisar; en esos casos el pedido no cambia.
  const status = refund.status ?? 'succeeded';
  const done = status === 'succeeded';
  let recorded: unknown;
  try {
    recorded = await deps.rpc('admin_order_refund_record', { p_id: order.id, p_amount_cents: refund.amount, p_refund_id: refund.id, p_status: status });
  } catch (e) {
    // Stripe ya lo tiene: reintentar usa la misma clave y apunta el mismo reembolso (no se devuelve dos veces).
    log(`panel: reembolso ${refund.id} (${status}) en Stripe pero sin apuntar: ${(e as Error).message}`);
    return { ok: false, error: 'record_error' };
  }
  // Stripe ha repetido un reembolso que ya había fallado: no se reabre; la próxima vez la clave es otra.
  if ((recorded as { status?: string } | null)?.status === 'already_failed') return { ok: false, error: 'refund_retry' };
  if (done) return { ok: true, pending: false, refundId: refund.id, amountCents: refund.amount };
  if (IN_PROGRESS.includes(status)) return { ok: true, pending: true, refundId: refund.id, amountCents: refund.amount };
  log(`panel: reembolso ${refund.id} con estado ${status}`);
  return { ok: false, error: 'stripe_error' };
}
