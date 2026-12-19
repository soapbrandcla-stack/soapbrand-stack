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
 * Plazo de reintento de los enlaces de pago de custom: un cobro que la base aún no conoce (el
 * reembolso o el pago de un enlace puede llegar antes que su cobro o que el enlace guardado) se
 * pide a Stripe que lo reintente solo mientras el evento tenga menos de 6 h. Pasado el plazo ya
 * no va a aparecer: 200 y una línea en el log, para no fallar durante días (Stripe acabaría
 * desactivando el endpoint y cortaría también los pedidos de la tienda).
 */
export const RETRY_WINDOW_S = 6 * 3600;
/**
 * Plazo de un reembolso que puede ser de un pedido de la tienda aún sin confirmar: el horizonte
 * de reintentos de Stripe (unos 3 días), como antes de los enlaces de pago. Si el pedido se
 * confirma en ese tiempo, el reintento lo apunta; si no, nunca se pierde antes de que Stripe
 * deje de reintentar por su cuenta.
 */
export const SHOP_RETRY_WINDOW_S = 72 * 3600;
const recent = (event: Stripe.Event, now: number, window = RETRY_WINDOW_S) =>
  typeof event.created === 'number' && now / 1000 - event.created < window;

const statusOf = (result: unknown) => (result as { status?: string } | null)?.status;

/**
 * Reembolso: primero el pedido de la tienda; si el pago no es de un pedido, el enlace de pago de
 * un custom (reembolsos hechos en el Dashboard de Stripe). Solo se pide el reintento si nadie lo
 * conoce y aún puede llegar (la base dice 'unknown_payment' y el evento está en plazo). El plazo
 * depende de por qué puede llegar: con solo un enlace vigente ('live_link'), 6 h; si puede ser de
 * un pedido de la tienda aún sin confirmar ('pending_order', o sin motivo), el de Stripe, ~3 días.
 * Lo que no es de la tienda ni de un custom se ignora (200).
 */
async function refund(event: Stripe.Event, pi: string, refunds: Record<string, unknown>[], rpc: Rpc, now: number): Promise<HandleResult> {
  const args = { p_event_id: event.id, p_type: event.type, p_payment_intent: pi, p_refunds: refunds };
  const order = await rpc('orders_refund_from_stripe', args);
  if (statusOf(order) !== 'unknown_payment') return { handled: true, result: order };
  const custom = await rpc('customs_refund_from_stripe', args);
  const status = statusOf(custom);
  if (status === 'unknown_payment') {
    const window = (custom as { reason?: string }).reason === 'live_link' ? RETRY_WINDOW_S : SHOP_RETRY_WINDOW_S;
    return recent(event, now, window) ? { handled: true, retry: true, result: custom } : { handled: false, ignored: true, result: custom };
  }
  if (status === 'ignored' || !status) return { handled: false, ignored: true, result: custom };
  return { handled: true, custom: true, result: custom };
}

/**
 * custom: el evento era de un enlace de pago de un custom (sin correos de pedido).
 * ignored: no es de la tienda ni de un custom, o ya no se va a poder casar: 200 y una línea en el log.
 */
export type HandleResult = { handled: boolean; retry?: boolean; custom?: boolean; ignored?: boolean; result?: unknown };

/**
 * El importe cobrado en euros: amount_total si la sesión va en euros; si Stripe la ha pasado a la
 * moneda del cliente (Adaptive Pricing), el importe de origen en euros de currency_conversion;
 * si no, null (la base lo deja para revisar sin tocar la señal ni la fase).
 */
export function amountEur(s: Pick<Stripe.Checkout.Session, 'currency' | 'amount_total' | 'currency_conversion'>): number | null {
  if (s.currency?.toLowerCase() === 'eur') return s.amount_total ?? null;
  const fx = s.currency_conversion;
  return fx && fx.source_currency?.toLowerCase() === 'eur' && typeof fx.amount_total === 'number' ? fx.amount_total : null;
}

/**
 * Cobro de un enlace de pago del panel: lo apunta la base con el importe que dice Stripe
 * (idempotente por evento). Si la base aún no conoce el enlace y la metadata dice que es
 * del panel (se acaba de crear y aún no se ha guardado), Stripe lo reintenta; un enlace
 * hecho fuera del panel, o que sigue sin aparecer pasado RETRY_WINDOW_S (p. ej. creado en otro
 * entorno con la misma cuenta de Stripe), no se reintenta: 200 y aviso en el log.
 */
async function customPayment(event: Stripe.Event, s: Stripe.Checkout.Session, link: string, rpc: Rpc, now: number): Promise<HandleResult> {
  const meta = s.metadata ?? {};
  const result = await rpc('customs_payment_from_stripe', {
    p_event_id: event.id,
    p_payment_link: link,
    p_session: s.id,
    p_amount_total: s.amount_total,
    p_payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
    p_currency: s.currency ?? null,
    p_amount_eur: amountEur(s),
  });
  const status = (result as { status?: string } | null)?.status;
  const ours = meta.origin === 'panel_custom' && !!meta.custom_id;
  return { handled: true, custom: true, retry: status === 'unknown_link' && ours && recent(event, now), result };
}

export async function handleEvent(event: Stripe.Event, rpc: Rpc, now: number = Date.now()): Promise<HandleResult> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = event.data.object as Stripe.Checkout.Session;
      // Pagos diferidos (p. ej. SEPA) llegan «completed» sin cobrar: se confirma al llegar el cobro.
      if (s.payment_status !== 'paid') return { handled: false };
      // Enlace de pago de un custom (señal o pago final): no es un pedido de la tienda.
      const link = typeof s.payment_link === 'string' ? s.payment_link : (s.payment_link?.id ?? null);
      if (link) return customPayment(event, s, link, rpc, now);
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
      // Una visita a un enlace de pago de custom que caduca sin pagar no es un pedido: nada que hacer.
      if (s.payment_link) return { handled: false };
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
      return refund(event, pi, [{ id: r.id, amount: r.amount, status, currency: r.currency ?? null }], rpc, now);
    }
    case 'charge.refunded': {
      const c = event.data.object as Stripe.Charge;
      const pi = typeof c.payment_intent === 'string' ? c.payment_intent : (c.payment_intent?.id ?? null);
      // Stripe ya no manda la lista de reembolsos en el cargo salvo que se pida: sin ella, llegan por refund.updated.
      // Con la divisa de cada reembolso (con Adaptive Pricing puede no ser el euro).
      const refunds = (c.refunds?.data ?? []).filter((r) => r.status === 'succeeded')
        .map((r) => ({ id: r.id, amount: r.amount, currency: r.currency ?? c.currency ?? null }));
      if (!pi || !refunds.length) return { handled: false };
      return refund(event, pi, refunds, rpc, now);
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
