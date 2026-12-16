import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { attention, BOARD, customCode, customerStats, euros, madrid, pipelineStats, shortDate } from '@/modules/crm/domain';
import { listCustomers, listCustoms } from '@/modules/crm/source';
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
  const [customs, customers] = crm ? await Promise.all([listCustoms(), listCustomers()]) : [[], []];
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
        {crm && <div className="pn-actions"><Link className="pn-btn is-main" href="/panel/customs/nuevo">+ Nuevo custom</Link></div>}
      </header>
      {sp['sin-permiso'] && <p className="pn-note is-bad" role="alert">Esa sección no es para tu rol.</p>}
      <Flash aviso={sp.aviso} />
      {crm ? (
        <>
          <section aria-label="Resumen"><dl className="pn-kpis">
            <div className="pn-card pn-kpi"><dt className="pn-m">Customs abiertos</dt><dd><strong>{open.length}</strong></dd><dd className="pn-dim">{euros(p.openCents)} en juego</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Lo urgente</dt><dd><strong>{urgent.length}</strong></dd><dd className="pn-dim">Entregas cerca o presupuestos sin respuesta</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Clientes</dt><dd><strong>{c.total}</strong></dd><dd className="pn-dim">+{c.newThisMonth} este mes</dd></div>
            <div className="pn-card pn-kpi"><dt className="pn-m">Ventas y margen</dt><dd><strong>—</strong></dd><dd className="pn-dim">Llegan con Pedidos y Finanzas</dd></div>
          </dl></section>
          <div className="pn-split">
            <section className="pn-card" aria-labelledby="urgente">
              <div className="pn-card-head"><h2 id="urgente">Lo urgente</h2><span className="pn-m">{urgent.length} asuntos</span></div>
              {urgent.length ? <ul className="pn-rows">{urgent.map(({ x, why }) => (
                <li className="pn-row" key={x.id}>
                  <span className="pn-chip is-warn">{why}</span>
                  <span><Link href={`/panel/customs/${x.id}`}>{x.title}</Link><br /><span className="pn-dim">{customCode(x.number)} · {x.customer.name || x.customer.email}</span></span>
                  <span className="pn-mono pn-end">{euros(x.quote_cents)}</span>
                </li>
              ))}</ul> : <div className="pn-empty"><span className="pn-pin">Nada</span><span className="pn-dim">Ni un fuego. Sospechoso, pero disfrútalo.</span></div>}
            </section>
            <aside>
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
        <p className="pn-dim">Tu sección es el Taller. Llega en la próxima entrega del panel.</p>
      )}
    </>
  );
}
