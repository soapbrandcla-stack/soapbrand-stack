import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { attention, BOARD, customCode, customerStats, euros, madrid, pipelineStats, shortDate } from '@/modules/crm/domain';
import { listCustomers, listCustoms } from '@/modules/crm/source';
import { lastUnitSizes, pieceState } from '@/modules/market/domain';
import { listMarket } from '@/modules/market/source';
import { canWriteOrders, STATUS_LABEL } from '@/modules/orders/domain';
import { listOrders } from '@/modules/orders/source';
import { canSee, requireStaff } from '@/modules/panel/auth';

const SALUDOS = [
  'Hoy toca vender ropa que, siendo sinceros, no te apetecía hacer.',
  'Otro día en la oficina. La oficina es un taller y huele a tinta.',
  'Los clientes no se atienden solos. Por desgracia.',
];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export default async function Inicio({ searchParams }: { searchParams: Promise<{ 'sin-permiso'?: string; aviso?: string }> }) {
  const me = await requireStaff('inicio');
  const sp = await searchParams;
  const now = new Date();
  const crm = canSee(me.role, 'customs');
  const shop = canSee(me.role, 'pedidos');
  const stock = canSee(me.role, 'market');
  const [customs, customers, orders, market] = await Promise.all([
    crm ? listCustoms() : [], crm ? listCustomers() : [], shop ? listOrders() : null, stock ? listMarket() : null,
  ]);
  // Piezas a la venta con alguna talla en su última unidad (datos reales del Market).
  const lastUnit = (market?.pieces ?? []).filter((x) => pieceState(x) === 'last').map((x) => ({ x, sizes: lastUnitSizes(x) }));
  const toPrepare = (orders?.counts.paid ?? 0) + (orders?.counts.preparing ?? 0);
  const review = (orders?.orders ?? []).filter((o) => o.status === 'needs_attention');
  const latest = (orders?.orders ?? []).slice(0, 3);
  const p = pipelineStats(customs, now);
  const c = customerStats(customers, now);
  const open = customs.filter((x) => x.stage !== 'cobrado' && x.stage !== 'perdido');
  const urgent = customs.map((x) => ({ x, why: attention(x, now) })).filter((u) => u.why);
  const { hour, weekday, day } = madrid(now);
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">{DIAS[weekday]} {shortDate(now.toISOString())} · expediente del día</span>
          <h1>{hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches'}, {me.name}.</h1>
          <p>{SALUDOS[day % SALUDOS.length]}</p>
        </div>
        <div className="pn-actions">
          {shop && canWriteOrders(me.role) && <Link className="pn-btn" href="/panel/pedidos?estado=paid">Preparar envíos</Link>}
          {crm && <Link className="pn-btn is-main" href="/panel/customs/nuevo">+ Nuevo custom</Link>}
        </div>
      </header>
      {sp['sin-permiso'] && <p className="pn-note is-bad" role="alert">Esa sección no es para tu rol.</p>}
      <Flash aviso={sp.aviso} />
      {crm ? (
        <>
          <section aria-label="Resumen"><dl className="pn-kpis">
            {shop && <div className="pn-card pn-kpi"><dt className="pn-m">Por preparar</dt><dd><strong>{toPrepare}</strong></dd><dd className="pn-dim"><Link href="/panel/pedidos?estado=paid">{toPrepare === 1 ? 'pedido' : 'pedidos'} pagados o en preparación</Link></dd></div>}
            <div className="pn-card pn-kpi"><dt className="pn-m">Customs abiertos</dt><dd><strong>{open.length}</strong></dd><dd className="pn-dim">{euros(p.openCents)} en juego</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Lo urgente</dt><dd><strong>{urgent.length + review.length + lastUnit.length}</strong></dd><dd className="pn-dim">Entregas cerca, presupuestos sin respuesta y últimas unidades</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Clientes</dt><dd><strong>{c.total}</strong></dd><dd className="pn-dim">+{c.newThisMonth} este mes</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Ventas y margen</dt><dd><strong>—</strong></dd><dd className="pn-dim">Llegan con Finanzas</dd></div>
          </dl></section>
          <div className="pn-split">
            <section className="pn-card" aria-labelledby="urgente">
              <div className="pn-card-head"><h2 id="urgente">Lo urgente</h2><span className="pn-m">{urgent.length + review.length + lastUnit.length} asuntos</span></div>
              {urgent.length + review.length + lastUnit.length ? <ul className="pn-rows">{review.map((o) => (
                <li className="pn-row" key={o.id}>
                  <span className="pn-chip is-hot">{STATUS_LABEL[o.status]}</span>
                  <span><Link href={`/panel/pedidos/${o.number}`}>Pedido #{o.number} · cobrado y a revisar</Link><br /><span className="pn-dim">{o.full_name} · reembolsar u ofrecer otra pieza</span></span>
                  <span className="pn-mono pn-end">{euros(o.total_cents)}</span>
                </li>
              ))}{urgent.map(({ x, why }) => (
                <li className="pn-row" key={x.id}>
                  <span className="pn-chip is-warn">{why}</span>
                  <span><Link href={`/panel/customs/${x.id}`}>{x.title}</Link><br /><span className="pn-dim">{customCode(x.number)} · {x.customer.name || x.customer.email}</span></span>
                  <span className="pn-mono pn-end">{euros(x.quote_cents)}</span>
                </li>
              ))}{lastUnit.map(({ x, sizes }) => (
                <li className="pn-row" key={x.id}>
                  <span className="pn-chip is-warn">Stock</span>
                  <span><Link href={`/panel/market/${x.slug}`}>Última unidad: {x.name}{sizes.length ? ` · ${sizes.join(', ')}` : ''}</Link><br /><span className="pn-dim">Cuando se agote, sale del Market y pasa a Archivo.</span></span>
                </li>
              ))}</ul> : <div className="pn-empty"><span className="pn-pin">Nada</span><span className="pn-dim">Ni un fuego. Sospechoso, pero disfrútalo.</span></div>}
            </section>
            <aside>
              {shop && <LatestOrders orders={latest} />}
              <section className="pn-card" aria-labelledby="encurso">
                <div className="pn-card-head"><h2 id="encurso">Customs en curso</h2><Link href="/panel/customs" className="pn-m">Ver tablero</Link></div>
                <dl className="pn-pairs">
                  {BOARD.slice(0, 4).map((b) => (
                    <div key={b.key}><dt className="pn-dim">{b.label}</dt><dd className="pn-mono">{customs.filter((x) => b.stages.includes(x.stage)).length}</dd></div>
                  ))}
                </dl>
              </section>
            </aside>
          </div>
        </>
      ) : (
        <>
          <p className="pn-dim">Tu sección es el Taller. Llega en la próxima entrega del panel. Mientras, puedes ver los pedidos.</p>
          {shop && <LatestOrders orders={latest} />}
        </>
      )}
    </>
  );
}

function LatestOrders({ orders }: { orders: { id: string; number: number; full_name: string; total_cents: number }[] }) {
  return (
    <section className="pn-card" aria-labelledby="ultimos">
      <div className="pn-card-head"><h2 id="ultimos">Últimos pedidos</h2><Link href="/panel/pedidos" className="pn-m">Ver todos</Link></div>
      {orders.length ? (
        <ul className="pn-rows">{orders.map((o) => (
          <li className="pn-row" key={o.id}><Link href={`/panel/pedidos/${o.number}`}>#{o.number} · {o.full_name}</Link><span className="pn-mono pn-end">{euros(o.total_cents)}</span></li>
        ))}</ul>
      ) : <p className="pn-dim pn-flat">Ninguno todavía.</p>}
    </section>
  );
}
