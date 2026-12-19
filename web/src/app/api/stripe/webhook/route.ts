import { siteUrl } from '@/lib/env';
import { serviceRpc } from '@/lib/supabase-service';
import { notifyOrder } from '@/modules/mail/notify';
import { mailConfigured, sendMail } from '@/modules/mail/send';
import type { OrderSummary } from '@/modules/payments/stripe';
import { handleEvent, verifyEvent } from '@/modules/payments/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers.get('stripe-signature');
  if (!secret || !signature) return new Response('missing signature', { status: 400 });
  let event;
  try {
    event = verifyEvent(await req.text(), signature, secret);
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  // Si la base falla, devolvemos 500 y Stripe reintenta; las funciones son idempotentes.
  const r = await handleEvent(event, (fn, args) => serviceRpc(fn, args));
  if (r.retry) {
    // Sin datos personales: solo el id y el tipo del evento (se busca en el panel de Stripe).
    console.warn(`stripe: ${event.type} ${event.id} de un pago que aún no está apuntado; no se marca como procesado y Stripe lo reintentará`);
    return new Response('retry later', { status: 500 });
  }
  if (r.ignored) {
    // Un pago que no es de la tienda ni de un custom, o que ya no va a aparecer: sin datos personales.
    const reason = (r.result as { reason?: string } | undefined)?.reason;
    const why = reason === 'pending_order'
      ? 'de un pago que no está apuntado y puede ser de un pedido aún sin confirmar; se ignora: cuando el pedido esté pagado, reenvíalo desde Stripe'
      : reason === 'live_link'
        ? 'de un pago que no está apuntado y puede ser de un enlace de pago de custom aún sin cobrar; se ignora (revísalo en el panel de Stripe)'
        : 'de un pago que no es de un pedido ni de un custom; se ignora (revísalo en el panel de Stripe si hace falta)';
    console.warn(`stripe: ${event.type} ${event.id} ${why}`);
    return Response.json({ received: true, handled: false });
  }
  const status = (r.result as { status?: string; order_id?: string } | undefined)?.status;
  if (r.custom) {
    // Enlace de pago de un custom: ningún correo. Sin datos personales en los logs.
    const review = (r.result as { review?: string | null } | undefined)?.review;
    if (status === 'already_paid' || status === 'unknown_link' || status === 'needs_review' || review) {
      console.warn(`stripe: ${event.type} ${event.id} de un enlace de pago de custom (${review ? `recorded, a revisar: ${review}` : status}); revísalo en el panel`);
    }
    return Response.json({ received: true, handled: r.handled });
  }
  const odd = ((r.result as { refunds?: { result?: string }[] } | undefined)?.refunds ?? [])
    .map((x) => x.result).filter((x) => x === 'not_refundable' || x === 'invalid_refund' || x === 'failed' || x === 'already_failed');
  if (odd.length) console.warn(`stripe: ${event.type} ${event.id} con reembolsos para revisar en el pedido (${odd.join(', ')})`);
  if (status === 'needs_attention' || status === 'unknown_session') {
    // Hasta que haya panel y emails: que al menos quede en los logs de Vercel.
    console.error('stripe: pedido a revisar', event.id, JSON.stringify(r.result));
  }
  // Correos solo al confirmar un pago (no con reembolsos ni otros eventos).
  if (r.handled && mailConfigured() && event.type.startsWith('checkout.session.')) {
    await notifyOrder(r.result as { status?: string; order_id?: string } | undefined, {
      getOrder: (id) => serviceRpc<OrderSummary | null>('order_status', { p_order: id }),
      send: (mail) => sendMail(mail, { apiKey: process.env.RESEND_API_KEY!, from: process.env.EMAIL_FROM! }),
      baseUrl: siteUrl(),
      shopTo: process.env.ORDER_NOTIFY_EMAIL || null,
    });
  }
  return Response.json({ received: true, handled: r.handled });
}
