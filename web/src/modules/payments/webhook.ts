/* Webhook de Stripe: firma, y traducción de eventos a funciones de la base (idempotentes). */
import Stripe from 'stripe';

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export function verifyEvent(rawBody: string, signature: string, secret: string): Stripe.Event {
  return Stripe.webhooks.constructEvent(rawBody, signature, secret);
}

const REFUND_STATUSES = ['succeeded', 'pending', 'requires_action', 'failed', 'canceled'];
/** Los métodos que ofrece el checkout (PAYMENT_METHODS en stripe.ts). Sin Bizum. */
const PAYMENT_METHOD_TYPES: string[] = ['card', 'link', 'paypal'];

/**
 * Un reembolso de un pago que aún no está apuntado (Stripe no garantiza el
 * orden: puede llegar antes que el cobro) no se marca como procesado en la
 * base; la ruta contesta con error y Stripe lo reintenta.
 */
function withRetry(result: unknown): HandleResult {
  const status = (result as { status?: string } | null)?.status;
  return status === 'unknown_payment' ? { handled: true, retry: true, result } : { handled: true, result };
}

/** custom: el evento era de un enlace de pago de un custom (sin correos de pedido). */
export type HandleResult = { handled: boolean; retry?: boolean; custom?: boolean; result?: unknown };

/**
 * Cobro de un enlace de pago del panel: lo apunta la base con el importe que dice Stripe
 * (idempotente por evento). Si la base aún no conoce el enlace y la metadata dice que es
 * del panel (se acaba de crear y aún no se ha guardado), Stripe lo reintenta; un enlace
 * hecho fuera del panel no se reintenta.
 */
async function customPayment(eventId: string, s: Stripe.Checkout.Session, link: string, rpc: Rpc): Promise<HandleResult> {
  const meta = s.metadata ?? {};
  const result = await rpc('customs_payment_from_stripe', {
    p_event_id: eventId,
    p_payment_link: link,
    p_session: s.id,
    p_amount_total: s.amount_total,
    p_payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
    p_custom: /^[0-9a-f-]{36}$/.test(meta.custom_id ?? '') ? meta.custom_id : null,
    p_kind: meta.kind === 'senal' || meta.kind === 'final' ? meta.kind : null,
  });
  const status = (result as { status?: string } | null)?.status;
  const ours = meta.origin === 'panel_custom' && !!meta.custom_id;
  return { handled: true, custom: true, retry: status === 'unknown_link' && ours, result };
}

export async function handleEvent(event: Stripe.Event, rpc: Rpc): Promise<HandleResult> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = event.data.object as Stripe.Checkout.Session;
      // Pagos diferidos (p. ej. SEPA) llegan «completed» sin cobrar: se confirma al llegar el cobro.
      if (s.payment_status !== 'paid') return { handled: false };
      // Enlace de pago de un custom (señal o pago final): no es un pedido de la tienda.
      const link = typeof s.payment_link === 'string' ? s.payment_link : (s.payment_link?.id ?? null);
      if (link) return customPayment(event.id, s, link, rpc);
      const result = await rpc('checkout_confirm_paid', {
        p_event_id: event.id,
        p_session: s.id,
        p_amount_total: s.amount_total,
        p_payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
      });
      return { handled: true, result };
    }
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const s = event.data.object as Stripe.Checkout.Session;
      const result = await rpc('checkout_expire', { p_event_id: event.id, p_session: s.id });
      return { handled: true, result };
    }
    // Reembolsos (los del panel y los hechos en el panel de Stripe). Solo
    // «succeeded» es dinero devuelto; «pending»/«requires_action» quedan en curso
    // y «failed»/«canceled», para revisar. Idempotente por evento y por id de reembolso.
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed': {
      const r = event.data.object as Stripe.Refund;
      const pi = typeof r.payment_intent === 'string' ? r.payment_intent : (r.payment_intent?.id ?? null);
      const status = event.type === 'refund.failed' ? 'failed' : r.status;
      if (!pi || !status || !REFUND_STATUSES.includes(status)) return { handled: false };
      const result = await rpc('orders_refund_from_stripe', {
        p_event_id: event.id, p_type: event.type, p_payment_intent: pi, p_refunds: [{ id: r.id, amount: r.amount, status }],
      });
      return withRetry(result);
    }
    case 'charge.refunded': {
      const c = event.data.object as Stripe.Charge;
      const pi = typeof c.payment_intent === 'string' ? c.payment_intent : (c.payment_intent?.id ?? null);
      // Stripe ya no manda la lista de reembolsos en el cargo salvo que se pida: sin ella, llegan por refund.updated.
      const refunds = (c.refunds?.data ?? []).filter((r) => r.status === 'succeeded').map((r) => ({ id: r.id, amount: r.amount }));
      if (!pi || !refunds.length) return { handled: false };
      const result = await rpc('orders_refund_from_stripe', { p_event_id: event.id, p_type: event.type, p_payment_intent: pi, p_refunds: refunds });
      return withRetry(result);
    }
    // Método de pago del pedido (Finanzas, «Cobros por método»). La sesión de checkout no dice con qué se
    // pagó; el cargo sí, sin pedir nada más a Stripe. Apple Pay y Google Pay llegan como «card».
    // Nunca se reintenta: si el cargo llega antes que el pedido pagado (lo normal), la base guarda el método
    // por payment intent y lo pasa al pedido al confirmarse ('deferred'); un cargo que no es de la tienda
    // (enlace de pago, Dashboard) se queda ahí sin más.
    case 'charge.succeeded': {
      const c = event.data.object as Stripe.Charge;
      const pi = typeof c.payment_intent === 'string' ? c.payment_intent : (c.payment_intent?.id ?? null);
      const method = c.payment_method_details?.type ?? null;
      if (!pi || c.status !== 'succeeded' || !method || !PAYMENT_METHOD_TYPES.includes(method)) return { handled: false };
      const result = await rpc('orders_payment_method_from_stripe', { p_event_id: event.id, p_payment_intent: pi, p_method: method });
      return { handled: true, result };
    }
    default:
      return { handled: false };
  }
}
