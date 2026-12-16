import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash } from '@/components/panel/Flash';
import { euros } from '@/modules/crm/domain';
import { moveOrder, refundOrder, requestRefund, saveOrderNote, saveTracking } from '@/modules/orders/actions';
import {
  addressLines, canRefund, canWriteOrders, eurosExact, isEmail, longStamp, NEXT_LABEL, nextStatus, orderHistory, parseOrderNumber,
  PAYMENT_LABEL, refundableCents, shortStamp, STATUS_CHIP, STATUS_LABEL, stripeTestUrl, ZONE_LABEL, type OrderDetail,
} from '@/modules/orders/domain';
import { getOrder } from '@/modules/orders/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Pedido' };

type Search = { aviso?: string; error?: string; reembolsar?: string };

function attention(o: OrderDetail): { title: string; text: string } {
  if (o.attention_text) return { title: 'Cobrado sin stock.', text: o.attention_text };
  if (o.paid_amount_cents != null && o.paid_amount_cents !== o.total_cents) {
    return { title: 'Cobrado con otro importe.', text: `Stripe cobró ${eurosExact(o.paid_amount_cents)} y el pedido era de ${eurosExact(o.total_cents)}. Revisa el pago antes de prepararlo, o reembólsalo.` };
  }
  return { title: 'Cobrado sin stock.', text: 'El pago llegó cuando la pieza ya no estaba libre (la reserva había caducado). Reembolsa el importe completo u ofrece otra pieza antes de 48 h.' };
}

const ordinal = (n: number) => `${n}.º pedido`;

export default async function Pedido({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<Search> }) {
  const me = await requireStaff('pedidos');
  const { numero } = await params;
  const sp = await searchParams;
  const number = parseOrderNumber(numero);
  const o = number ? await getOrder(number) : null;
  if (!o) notFound();

  const write = canWriteOrders(me.role);
  const owner = canRefund(me.role);
  const left = refundableCents(o);
  const next = nextStatus(o.status);
  const stripe = stripeTestUrl(o.stripe_payment_intent);
  const method = o.payment_method ? PAYMENT_LABEL[o.payment_method] ?? null : null;
  const confirm = owner && left > 0 && sp.reembolsar === '1';
  const history = orderHistory(o);
  const fee = o.fee_cents ?? null;
  const paid = o.paid_amount_cents;
  const hidden = <><input type="hidden" name="id" value={o.id} /><input type="hidden" name="numero" value={o.number} /></>;
  const canTrack = write && ['paid', 'preparing', 'needs_attention', 'shipped'].includes(o.status);
  const alert = o.status === 'needs_attention' ? attention(o) : null;

  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/pedidos">Pedidos</Link><span aria-hidden="true">/</span><span>#{o.number}</span></nav>
      <header className="pn-head">
        <div>
          <div className="pn-title-row"><h1>Pedido <span className="pn-mono">#{o.number}</span></h1><span className={`pn-chip ${STATUS_CHIP[o.status]}`}>{STATUS_LABEL[o.status]}</span></div>
          <span className="pn-dim">{longStamp(o.paid_at ?? o.created_at)} · Stripe Checkout{method ? ` · ${method.toLowerCase()}` : ''}</span>
        </div>
        <div className="pn-actions">
          {stripe && <a className="pn-btn" href={stripe} target="_blank" rel="noopener noreferrer">Ver en Stripe<span className="pn-sr"> (modo prueba, se abre en otra pestaña)</span></a>}
          {isEmail(o.email) && <a className="pn-btn" href={`mailto:${o.email}?subject=${encodeURIComponent(`Tu pedido #${o.number} en SOAPBRXND`)}`}>Escribir al cliente</a>}
          {write && next && (next !== 'shipped' || o.tracking_number) && (
            <form action={moveOrder}>{hidden}<input type="hidden" name="estado" value={next} />
              <button className={'pn-btn' + (owner && left > 0 && o.status === 'needs_attention' ? '' : ' is-main')} type="submit">{NEXT_LABEL[next]}</button>
            </form>
          )}
          {owner && left > 0 && <Link className="pn-btn is-main" href={`/panel/pedidos/${o.number}?reembolsar=1#reembolso`}>Reembolsar {euros(left)}</Link>}
          {write && !owner && left > 0 && !o.refund_requested_at && (
            <form action={requestRefund}>{hidden}<button className="pn-btn" type="submit">Pedir reembolso</button></form>
          )}
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />

      {alert && (
        <div className="pn-alert" role="alert">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></svg>
          <div><strong>{alert.title}</strong> <span>{alert.text}</span></div>
        </div>
      )}
      {o.refund_requested_at && o.status !== 'refunded' && (
        <p className="pn-note is-bad" role="status">Reembolso pedido{o.refund_requested_by ? ` por ${o.refund_requested_by}` : ''} el {shortStamp(o.refund_requested_at)}.{owner ? ' Revísalo y hazlo con «Reembolsar».' : ' Lo hace el dueño.'}</p>
      )}

      {confirm && (
        <section className="pn-card pn-confirm" id="reembolso" aria-labelledby="reembolso-titulo">
          <h2 id="reembolso-titulo">Confirmar reembolso</h2>
          <p>Se devolverán <strong>{eurosExact(left)}</strong> {o.card_last4 ? `a la tarjeta terminada en ${o.card_last4}` : 'al mismo medio de pago con el que se cobró'}. No se puede deshacer.</p>
          <div className="pn-actions">
            <Link className="pn-btn" href={`/panel/pedidos/${o.number}`}>Cancelar</Link>
            <form action={refundOrder}>{hidden}<button className="pn-btn is-main" type="submit">Confirmar reembolso</button></form>
          </div>
        </section>
      )}

      <div className="pn-split">
        <div>
          <section className="pn-card pn-flush" aria-labelledby="piezas">
            <h2 id="piezas" className="pn-pad">Piezas</h2>
            <div className="pn-scroll">
              <table className="pn-t is-narrow">
                <thead><tr><th scope="col">Pieza</th><th scope="col" className="pn-hide-narrow">SKU</th><th scope="col" className="pn-num">Uds.</th><th scope="col" className="pn-num">Importe</th></tr></thead>
                <tbody>
                  {o.lines.map((l, i) => (
                    <tr key={i}>
                      <th scope="row"><span className="pn-piece">
                        {l.image_url
                          ? <img className="pn-thumb" src={l.image_url} alt={l.image_alt ?? ''} width={48} height={48} loading="lazy" />
                          : <span className="pn-thumb is-empty" aria-hidden="true">Sin foto</span>}
                        <span className="pn-stack-tight"><span className="pn-pin pn-piece-name">{l.product_name}</span>{l.variant_label && <span className="pn-dim pn-xsmall">{l.variant_label}</span>}<span className="pn-dim pn-xsmall pn-mono pn-show-narrow">{l.sku}</span></span>
                      </span></th>
                      <td className="pn-mono pn-dim pn-xsmall pn-hide-narrow">{l.sku}</td>
                      <td className="pn-mono pn-num">{l.quantity}</td>
                      <td className="pn-mono pn-num">{eurosExact(l.line_cents)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><th scope="row" className="pn-dim" colSpan={2}>Envío {(ZONE_LABEL[o.zone] ?? o.zone).toLowerCase()}</th><td className="pn-hide-narrow" /><td className="pn-mono pn-num">{eurosExact(o.shipping_cents)}</td></tr>
                  <tr><th scope="row" colSpan={2}>Total cobrado</th><td className="pn-hide-narrow" /><td className="pn-mono pn-num"><strong>{paid != null ? eurosExact(paid) : '—'}</strong></td></tr>
                  {o.refunded_cents > 0 && <tr><th scope="row" className="pn-dim" colSpan={2}>Reembolsado</th><td className="pn-hide-narrow" /><td className="pn-mono pn-num">−{eurosExact(o.refunded_cents)}</td></tr>}
                </tfoot>
              </table>
            </div>
          </section>

          <section className="pn-card" aria-labelledby="historial">
            <h2 id="historial">Historial</h2>
            <ol className="pn-rows">
              {history.map((e, i) => (
                <li className="pn-row" key={i}>
                  <time className="pn-mono pn-dim pn-xsmall pn-stamp" dateTime={e.at}>{shortStamp(e.at)}</time>
                  <span>{e.body}</span>
                </li>
              ))}
            </ol>
            {write ? (
              <form action={saveOrderNote} className="pn-col-form pn-gap-top">
                {hidden}
                <label className="pn-field"><span className="pn-m">Nota interna</span>
                  <textarea className="pn-in" name="nota" rows={3} maxLength={2000} placeholder="Solo la ve el equipo" defaultValue={o.internal_note ?? ''} />
                </label>
                <div><button className="pn-btn" type="submit">Guardar nota</button></div>
              </form>
            ) : (
              <div className="pn-gap-top"><span className="pn-m">Nota interna</span><p className="pn-small pn-pre">{o.internal_note || 'Sin nota.'}</p></div>
            )}
          </section>
        </div>

        <aside>
          <section className="pn-card pn-stack" aria-labelledby="cliente">
            <div className="pn-card-head"><h2 id="cliente">Cliente</h2>{o.customer && !o.customer.anonymized && <Link href={`/panel/clientes/${o.customer.id}`} className="pn-small">Ver ficha<span className="pn-sr"> de {o.full_name}</span></Link>}</div>
            <span>{o.full_name}</span>
            <span className="pn-dim pn-small pn-break">{[o.email, o.phone].filter(Boolean).join(' · ')}</span>
            <span className="pn-chips">
              {o.customer ? <span className="pn-chip">{ordinal(o.customer.nth)}</span> : <span className="pn-chip">Sin ficha en el CRM</span>}
              {o.customer && o.customer.waitlist_count > 0 && <span className="pn-chip">Lista de espera</span>}
            </span>
          </section>

          <section className="pn-card pn-stack" aria-labelledby="envio">
            <h2 id="envio">Envío</h2>
            <address className="pn-address">{addressLines(o.address, o.zone).map((l, i) => <span key={i}>{l}</span>)}</address>
            {canTrack ? (
              <form action={saveTracking} className="pn-col-form">
                {hidden}
                <label className="pn-field"><span className="pn-m">Nº de seguimiento</span>
                  <input className="pn-in" name="seguimiento" defaultValue={o.tracking_number ?? ''} required maxLength={60} autoComplete="off" />
                </label>
                <label className="pn-field"><span className="pn-m">Transportista (opcional)</span>
                  <input className="pn-in" name="transportista" defaultValue={o.carrier ?? ''} maxLength={40} autoComplete="off" />
                </label>
                <div className="pn-actions">
                  <button className="pn-btn" type="submit">Guardar</button>
                  {o.status === 'preparing' && <button className="pn-btn is-main" type="submit" name="enviar" value="1">Guardar y marcar enviado</button>}
                </div>
              </form>
            ) : (
              <dl className="pn-pairs">
                <div><dt className="pn-dim">Nº de seguimiento</dt><dd className="pn-mono">{o.tracking_number ?? '—'}</dd></div>
                {o.carrier && <div><dt className="pn-dim">Transportista</dt><dd>{o.carrier}</dd></div>}
              </dl>
            )}
            {(o.shipped_at || o.delivered_at) && (
              <dl className="pn-pairs">
                {o.shipped_at && <div><dt className="pn-dim">Enviado</dt><dd>{longStamp(o.shipped_at)}</dd></div>}
                {o.delivered_at && <div><dt className="pn-dim">Entregado</dt><dd>{longStamp(o.delivered_at)}</dd></div>}
              </dl>
            )}
          </section>

          <section className="pn-card" aria-labelledby="pago">
            <h2 id="pago">Pago</h2>
            <dl className="pn-pairs">
              <div><dt className="pn-dim">Método</dt><dd>{method ? `${method}${o.card_last4 ? ` ···· ${o.card_last4}` : ''}` : 'Stripe Checkout'}</dd></div>
              <div><dt className="pn-dim">Cobrado</dt><dd className="pn-mono">{paid != null ? eurosExact(paid) : 'Sin cobrar'}</dd></div>
              <div><dt className="pn-dim">Comisión Stripe</dt><dd className="pn-mono">{fee != null ? `−${eurosExact(fee)}` : 'Pendiente'}</dd></div>
              {o.refunded_cents > 0 && <div><dt className="pn-dim">Reembolsado</dt><dd className="pn-mono">−{eurosExact(o.refunded_cents)}</dd></div>}
              <div className="is-total"><dt>Neto</dt><dd className="pn-mono">{paid != null && fee != null ? eurosExact(paid - fee - o.refunded_cents) : 'Pendiente'}</dd></div>
            </dl>
            {fee == null && paid != null && <p className="pn-dim pn-xsmall pn-gap-top">La comisión llega con Finanzas: sin ella no se calcula el neto.</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
