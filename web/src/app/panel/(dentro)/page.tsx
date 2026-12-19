import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { attention, BOARD, customCode, customerStats, euros, madrid, pipelineStats, shortDate } from '@/modules/crm/domain';
import { listCustomers, listCustoms } from '@/modules/crm/source';
import { lastUnitSizes, pieceState } from '@/modules/market/domain';
import { listMarket } from '@/modules/market/source';
import { dropReminder, nextDrop } from '@/modules/drops/domain';
import { dropsNow, listDrops } from '@/modules/drops/source';
import { canWriteOrders, STATUS_LABEL } from '@/modules/orders/domain';
import { deltaText, parseRange, RANGES, type HomeSales, type RangeKey } from '@/modules/orders/sales';
import { homeSales, listOrders } from '@/modules/orders/source';
import { canSee, requireStaff } from '@/modules/panel/auth';
import { MARGIN_TARGET_BP } from '@/modules/finance/domain';
import { homeMargin } from '@/modules/finance/source';
import { hrs, type WorkshopSummary } from '@/modules/workshop/domain';
import { getWorkshopSummary } from '@/modules/workshop/source';

const SALUDOS = [
  'Hoy toca vender ropa que, siendo sinceros, no te apetecía hacer.',
  'Otro día en la oficina. La oficina es un taller y huele a tinta.',
  'Los clientes no se atienden solos. Por desgracia.',
];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export default async function Inicio({ searchParams }: { searchParams: Promise<{ 'sin-permiso'?: string; aviso?: string; ventas?: string }> }) {
  const me = await requireStaff('inicio');
  const sp = await searchParams;
  const now = new Date();
  const crm = canSee(me.role, 'customs');
  const shop = canSee(me.role, 'pedidos');
  const stock = canSee(me.role, 'market');
  // Ventas y drops: dueño y tienda (admin_home_sales / admin_drops). El taller no ve dinero.
  const money = canSee(me.role, 'colecciones');
  const taller = canSee(me.role, 'taller');
  // Margen medio: solo el dueño (Finanzas). Si falla, el Inicio sigue y lo dice.
  const finance = canSee(me.role, 'finanzas');
  const [customs, customers, orders, market, sales, drops, workshop, margin] = await Promise.all([
    crm ? listCustoms() : [], crm ? listCustomers() : [], shop ? listOrders() : null, stock ? listMarket() : null,
    money ? homeSales() : null, money ? listDrops() : null, taller ? getWorkshopSummary() : null,
    finance ? homeMargin().catch((e: Error) => { console.error('panel: margen medio', e.message); return 'error' as const; }) : null,
  ]);
  const range = parseRange(sp.ventas);
  const coming = drops ? nextDrop(drops.drops, dropsNow()) : null;
  // Piezas a la venta con alguna talla en su última unidad (datos reales del Market).
  const lastUnit = (market?.pieces ?? []).filter((x) => pieceState(x) === 'last').map((x) => ({ x, sizes: lastUnitSizes(x) }));
  const toPrepare = (orders?.counts.paid ?? 0) + (orders?.counts.preparing ?? 0);
  const review = (orders?.orders ?? []).filter((o) => o.status === 'needs_attention');
  const latest = (orders?.orders ?? []).slice(0, 3);
  const p = pipelineStats(customs, now);
  const c = customerStats(customers, now);
  const open = customs.filter((x) => x.stage !== 'cobrado' && x.stage !== 'perdido');
  const urgent = customs.map((x) => ({ x, why: attention(x, now) })).filter((u) => u.why);
  const nUrgent = urgent.length + review.length + lastUnit.length + (coming ? 1 : 0);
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
          {taller && !crm && <Link className="pn-btn is-main" href="/panel/taller/fichar">Fichar horas</Link>}
        </div>
      </header>
      {sp['sin-permiso'] && <p className="pn-note is-bad" role="alert">Esa sección no es para tu rol.</p>}
      <Flash aviso={sp.aviso} />
      {crm ? (
        <>
          <section aria-label="Resumen"><dl className="pn-kpis">
            {sales && <>
              <div className="pn-card pn-kpi"><dt className="pn-m">Ventas hoy</dt><dd><strong>{euros(sales.today.cents)}</strong></dd>
                <dd className="pn-dim">{sales.today.orders} {sales.today.orders === 1 ? 'pedido' : 'pedidos'}{sales.today.avgCents != null && ` · ticket medio ${euros(sales.today.avgCents)}`}</dd></div>
              <div className="pn-card pn-kpi"><dt className="pn-m">{sales.month.label}</dt><dd><strong>{euros(sales.month.cents)}</strong></dd>
                <dd className={sales.month.deltaBp != null && sales.month.deltaBp > 0 ? 'pn-ok' : 'pn-dim'}>{deltaText(sales.month)}</dd></div>
            </>}
            {shop && <div className="pn-card pn-kpi"><dt className="pn-m">Por preparar</dt><dd><strong>{toPrepare}</strong> <span className="pn-dim">{toPrepare === 1 ? 'pedido' : 'pedidos'}</span></dd>
              <dd>{review.length ? <Link className="pn-hot" href="/panel/pedidos?estado=needs_attention">{review.length} a revisar: cobrado sin stock</Link> : <Link className="pn-dim" href="/panel/pedidos?estado=paid">Pagados o en preparación</Link>}</dd></div>}
            <div className="pn-card pn-kpi"><dt className="pn-m">Customs abiertos</dt><dd><strong>{open.length}</strong> <span className="pn-dim">· {euros(p.openCents)}</span></dd><dd className="pn-dim">{c.total} clientes · +{c.newThisMonth} este mes</dd></div>
            {finance && <MarginKpi m={margin} />}
          </dl></section>
          {sales && <SalesCard sales={sales} range={range} />}
          <div className="pn-split">
            <section className="pn-card" aria-labelledby="urgente">
              <div className="pn-card-head"><h2 id="urgente">Lo urgente</h2><span className="pn-m">{nUrgent} {nUrgent === 1 ? 'asunto' : 'asuntos'}</span></div>
              {nUrgent ? <ul className="pn-rows">{review.map((o) => (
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
              ))}{coming && <DropRow drop={coming} />}</ul> : <div className="pn-empty"><span className="pn-pin">Nada</span><span className="pn-dim">Ni un fuego. Sospechoso, pero disfrútalo.</span></div>}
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
              {workshop && <WorkshopCard w={workshop} />}
            </aside>
          </div>
        </>
      ) : (
        <>
          <div className="pn-split">
            <div>{workshop && <WorkshopCard w={workshop} />}</div>
            <aside>{shop && <LatestOrders orders={latest} />}</aside>
          </div>
        </>
      )}
    </>
  );
}

/** «Margen medio» del mes (solo el dueño): lo vendido con coste completo, tras materiales, taller y comisiones. */
function MarginKpi({ m }: { m: Awaited<ReturnType<typeof homeMargin>> | 'error' | null }) {
  if (m === 'error') return <div className="pn-card pn-kpi"><dt className="pn-m">Margen medio</dt><dd><strong className="pn-kpi-text">Sin cifra</strong></dd><dd className="pn-dim">No se ha podido calcular. Mira <Link href="/panel/finanzas">Finanzas</Link>.</dd></div>;
  if (!m) return <div className="pn-card pn-kpi"><dt className="pn-m">Margen medio</dt><dd><strong className="pn-kpi-text">Sin ventas</strong></dd><dd className="pn-dim">Este mes aún no hay ventas con coste</dd></div>;
  return (
    <div className="pn-card pn-kpi"><dt className="pn-m">Margen medio</dt>
      <dd><strong className={m.marginBp < MARGIN_TARGET_BP ? 'pn-warn' : undefined}>{Math.round(m.marginBp / 100)} %</strong></dd>
      <dd className="pn-dim"><Link className="pn-dim" href="/panel/finanzas">tras materiales, taller y comisiones</Link>{m.uncosted > 0 && ` · ${m.uncosted} sin coste`}</dd></div>
  );
}

/** «Taller esta semana»: órdenes por hacer, horas previstas de la semana y material por pedir. */
function WorkshopCard({ w }: { w: WorkshopSummary }) {
  return (
    <section className="pn-card" aria-labelledby="taller-semana">
      <div className="pn-card-head"><h2 id="taller-semana">Taller esta semana</h2><Link href="/panel/taller" className="pn-m">Ver taller</Link></div>
      <dl className="pn-pairs">
        <div><dt>Piezas en cola</dt><dd className="pn-mono">{w.queued}</dd></div>
        <div><dt>Horas previstas</dt><dd className="pn-mono">{hrs(w.plannedMinutes)}</dd></div>
        <div><dt>Material por pedir</dt><dd className={'pn-mono' + (w.materialsToOrder ? ' pn-warn' : '')}>{w.materialsToOrder}</dd></div>
      </dl>
    </section>
  );
}

function DropRow({ drop }: { drop: Parameters<typeof dropReminder>[0] & { slug: string } }) {
  const r = dropReminder(drop);
  return (
    <li className="pn-row">
      <span className="pn-chip">Drop</span>
      <span><Link href={`/panel/colecciones/${drop.slug}#aviso`}>{r.title}</Link><br /><span className="pn-dim">{r.detail}</span></span>
    </li>
  );
}

/** Ventas de la tienda y customs cobrados, netos de reembolsos. El periodo va por enlace (?ventas=): sin JS. */
function SalesCard({ sales, range }: { sales: HomeSales; range: RangeKey }) {
  const s = sales.ranges[range];
  const max = Math.max(1, ...s.bars.map((b) => b.cents));
  return (
    <section className="pn-card pn-sales" aria-labelledby="ventas">
      <div className="pn-inline is-spread">
        <h2 id="ventas" tabIndex={-1}>Ventas</h2>
        <nav className="pn-pills" aria-label="Periodo de ventas">
          {RANGES.map((r) => (
            <Link key={r.key} className="pn-pill" href={`/panel?ventas=${r.key}#ventas`} aria-current={r.key === range ? 'true' : undefined} scroll={false}>{r.label}</Link>
          ))}
        </nav>
      </div>
      <p className="pn-sales-total"><strong>{euros(s.total)}</strong> <span className="pn-m">{s.caption}</span></p>
      <div className="pn-bars" role="img" aria-label={`Ventas por ${range === '12m' ? 'mes' : 'día'}, ${s.caption}: ${euros(s.total)} en total. Máximo ${euros(max === 1 && s.total === 0 ? 0 : max)}.`}>
        {s.bars.map((b, i) => <span key={i} title={`${b.label}: ${euros(b.cents)}`} style={{ height: `${Math.max(1, Math.round((b.cents / max) * 100))}%` }} />)}
      </div>
      <div className="pn-inline is-spread pn-m" aria-hidden="true"><span>{s.from}</span><span>{range === '12m' ? 'este mes' : 'hoy'}</span></div>
      {s.shop != null && s.customs != null && (
        <dl className="pn-sales-split">
          <div><dt className="pn-m">Tienda</dt><dd>{euros(s.shop)}</dd></div>
          <div><dt className="pn-m">Customs cobrados</dt><dd>{euros(s.customs)}</dd></div>
        </dl>
      )}
      <p className="pn-dim pn-xsmall pn-flat">Con IVA, neto de reembolsos. La conversión llega cuando haya analítica.</p>
    </section>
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
