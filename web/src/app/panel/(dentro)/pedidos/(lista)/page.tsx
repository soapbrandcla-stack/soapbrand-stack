import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { euros } from '@/modules/crm/domain';
import { markShipped } from '@/modules/orders/actions';
import { canWriteOrders, dayTime, itemsSummary, PAYMENT_LABEL, shipDays, STATUS_CHIP, STATUS_LABEL, TABS, ZONE_LABEL } from '@/modules/orders/domain';
import { listOrders } from '@/modules/orders/source';
import { HOLD_MINUTES } from '@/modules/payments/stripe';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Pedidos' };

type Search = { estado?: string; q?: string; aviso?: string; error?: string; pedido?: string };

export default async function Pedidos({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireStaff('pedidos');
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.estado) ? sp.estado! : 'todos';
  const q = (sp.q ?? '').slice(0, 120);
  const { orders, counts, kpis } = await listOrders(tab, q);
  const write = canWriteOrders(me.role);
  const qs = (k: string) => `/panel/pedidos?estado=${k}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Operación · pedidos de la tienda</span>
          <h1>Pedidos</h1>
          <p>Gente que pagó de verdad por esto. Trátalos bien.</p>
        </div>
        {write && (
          <div className="pn-actions">
            <button className="pn-btn" type="submit" form="pn-seleccion" formAction="/panel/pedidos/exportar">Exportar CSV</button>
            <button className="pn-btn" type="submit" form="pn-seleccion">Imprimir etiquetas</button>
            <button className="pn-btn is-main" type="submit" form="pn-seleccion" formAction={markShipped}>Marcar como enviados</button>
          </div>
        )}
      </header>
      <Flash aviso={sp.aviso} error={sp.error} pedido={sp.pedido} />
      <div className="pn-inline is-spread">
        <nav className="pn-pills" aria-label="Filtrar por estado">
          {TABS.map((t) => (
            <Link key={t.key} href={qs(t.key)} className="pn-pill" aria-current={t.key === tab ? 'true' : undefined}>
              {t.label} · {counts[t.key] ?? 0}
            </Link>
          ))}
        </nav>
        <form role="search" className="pn-inline pn-search" action="/panel/pedidos">
          <input type="hidden" name="estado" value={tab} />
          <label className="pn-field"><span className="pn-m">Buscar</span>
            <input className="pn-in" type="search" name="q" defaultValue={q} placeholder="Nº, email, nombre o SKU" />
          </label>
          <button className="pn-btn" type="submit">Buscar</button>
        </form>
      </div>
      {write && <p className="pn-dim pn-small">Marca pedidos para enviarlos, imprimir sus etiquetas o exportarlos. Sin marcar ninguno, el CSV sale de la lista que ves y las etiquetas, de los pagados y en preparación.</p>}
      <form id="pn-seleccion" action="/panel/pedidos/etiquetas" method="get" className="pn-card pn-flush">
        <input type="hidden" name="estado" value={tab} />
        {q && <input type="hidden" name="q" value={q} />}
        {orders.length > 0 ? (
          <div className="pn-scroll">
            <table className="pn-t is-cards" aria-label="Pedidos">
              <thead><tr>
                {write && <th scope="col"><span className="pn-sr">Seleccionar</span></th>}
                <th scope="col">Nº</th><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Piezas</th>
                <th scope="col">Pago</th><th scope="col" className="pn-num">Total</th><th scope="col">Estado</th>
              </tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    {write && <td className="pn-pick"><label className="pn-hit"><input type="checkbox" name="ids" value={o.id} aria-label={`Seleccionar pedido #${o.number}`} /></label></td>}
                    <th scope="row"><Link className="pn-mono" href={`/panel/pedidos/${o.number}`}>#{o.number}</Link></th>
                    <td className="pn-dim pn-mono pn-xsmall">{dayTime(o.paid_at ?? o.created_at)}</td>
                    <td><span className="pn-stack-tight"><span>{o.full_name}</span><span className="pn-dim pn-xsmall">{ZONE_LABEL[o.zone] ?? o.zone}</span></span></td>
                    <td className="pn-dim">{itemsSummary(o.lines)}</td>
                    <td className="pn-dim pn-hide-sm">{o.payment_method ? PAYMENT_LABEL[o.payment_method] ?? 'Stripe' : 'Stripe'}</td>
                    <td className="pn-mono pn-num">{euros(o.total_cents)}{o.refunded_cents > 0 && o.status !== 'refunded' && <span className="pn-dim pn-xsmall"> · −{euros(o.refunded_cents)}</span>}</td>
                    <td><span className="pn-chips">
                      <span className={`pn-chip ${STATUS_CHIP[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                      {o.refund_requested_at && o.status !== 'refunded' && <span className="pn-chip is-hot">Reembolso pedido</span>}
                    </span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pn-empty is-center">
            <span className="pn-pin">Nada por aquí</span>
            <span className="pn-dim">Disfruta el silencio antes del próximo drop.</span>
          </div>
        )}
      </form>
      <section aria-label="Resumen de pedidos"><dl className="pn-kpis">
        <div className="pn-card pn-kpi"><dt className="pn-m">Reservas vivas</dt>
          <dd><strong className="pn-kpi-text">{kpis.live_holds} {kpis.live_holds === 1 ? 'pago a medias' : 'pagos a medias'}</strong></dd>
          <dd className="pn-dim">Caducan solas a los {HOLD_MINUTES} min y liberan el stock.</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Envío medio</dt>
          <dd><strong className="pn-kpi-text">{shipDays(kpis.ship_avg_days)}</strong></dd>
          <dd className="pn-dim">Del pago a marcarlo como enviado (90 días).</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Devoluciones del mes</dt>
          <dd><strong className="pn-kpi-text">{kpis.refunds_month_count} · {euros(kpis.refunds_month_cents)}</strong></dd>
          <dd className="pn-dim">Los customs no admiten desistimiento.</dd></div>
      </dl></section>
    </>
  );
}
