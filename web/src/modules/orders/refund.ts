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

export type RefundError = 'forbidden' | 'stripe_live' | 'not_refundable' | 'no_payment_intent' | 'stripe_error' | 'record_error';
export type RefundResult = { ok: true; refundId: string; amountCents: number } | { ok: false; error: RefundError };

export type RefundDeps = {
  role: Role;
  key: string | undefined;
  stripe: (key: string) => StripeLike;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>;
  log?: (message: string) => void;
};

type Order = Pick<OrderDetail, 'id' | 'status' | 'paid_amount_cents' | 'refunded_cents' | 'stripe_payment_intent' | 'refunds'>;

/** Devuelve todo lo que queda por devolver del pedido. */
export async function executeRefund(order: Order, deps: RefundDeps): Promise<RefundResult> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (!canRefund(deps.role)) return { ok: false, error: 'forbidden' };
  // Nunca una clave de verdad desde el panel (y nunca se imprime la clave).
  if (!isStripeTestKey(deps.key)) return { ok: false, error: 'stripe_live' };
  const amount = refundableCents(order);
  if (amount <= 0) return { ok: false, error: 'not_refundable' };
  if (!order.stripe_payment_intent) return { ok: false, error: 'no_payment_intent' };

  let refund: { id: string; amount: number; status?: string | null };
  try {
    refund = await deps.stripe(deps.key!).refunds.create(
      { payment_intent: order.stripe_payment_intent, amount },
      { idempotencyKey: refundKey(order.id, amount, order.refunds.length + 1) },
    );
  } catch (e) {
    const err = e as { type?: string; code?: string };
    log(`panel: reembolso de Stripe rechazado (${err.type ?? 'error'}${err.code ? `/${err.code}` : ''})`);
    return { ok: false, error: 'stripe_error' };
  }
  if (refund.status === 'failed' || refund.status === 'canceled') {
    log(`panel: reembolso ${refund.id} con estado ${refund.status}`);
    return { ok: false, error: 'stripe_error' };
  }
  try {
    await deps.rpc('admin_order_refund_record', { p_id: order.id, p_amount_cents: refund.amount, p_refund_id: refund.id });
  } catch (e) {
    // Stripe ya devolvió el dinero: reintentar usa la misma clave y apunta el mismo reembolso (no se devuelve dos veces).
    log(`panel: reembolso ${refund.id} hecho en Stripe pero sin apuntar: ${(e as Error).message}`);
    return { ok: false, error: 'record_error' };
  }
  return { ok: true, refundId: refund.id, amountCents: refund.amount };
}
