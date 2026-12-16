import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { ago, attention, BOARD, customCode, euros, KIND_LABEL, pct, pipelineStats, shortDate, STAGE_LABEL, type CustomerKind } from '@/modules/crm/domain';
import { listCustoms } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Customs' };

const FILTERS: [string, string][] = [['all', 'Todos'], ['particular', 'Particulares'], ['artista', 'Artistas y agencias'], ['empresa', 'Empresas y eventos']];

export default async function Customs({ searchParams }: { searchParams: Promise<{ tipo?: string; vista?: string; aviso?: string; error?: string }> }) {
  await requireStaff('customs');
  const { tipo = 'all', vista, aviso, error } = await searchParams;
  const now = new Date();
  const all = await listCustoms();
  const list = all.filter((c) => tipo === 'all' || c.customer.kind === (tipo as CustomerKind));
  // Las cifras siguen al filtro de tipo de cliente, igual que el tablero.
  const p = pipelineStats(list, now);
  const lista = vista === 'lista';
  const q = (o: Record<string, string>) => '/panel/customs?' + new URLSearchParams({ tipo, ...(lista ? { vista: 'lista' } : {}), ...o }).toString();
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">CRM · encargos y eventos</span>
          <h1>Customs</h1>
          <p>Del «¿me hacéis algo?» a la factura cobrada.</p>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href={`/panel/customs?tipo=${tipo}${lista ? '' : '&vista=lista'}`}>{lista ? 'Vista tablero' : 'Vista lista'}</Link>
          <Link className="pn-btn is-main" href="/panel/customs/nuevo">+ Nuevo custom</Link>
        </div>
      </header>
      <Flash aviso={aviso} error={error} />
      <section className="pn-kpis" aria-label="Embudo">
        <div className="pn-card pn-kpi"><span className="pn-m">En juego</span><strong>{euros(p.openCents)}</strong><span className="pn-dim">Presupuestos abiertos y en curso</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">Cierre</span><strong>{pct(p.closeBp)}</strong><span className="pn-dim">Presupuestos aceptados · 6 meses</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">Ticket medio</span><strong>{euros(p.avgTicketCents)}</strong><span className="pn-dim">Customs cobrados</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">De solicitud a entrega</span><strong>{p.leadDays == null ? '—' : `${p.leadDays} días`}</strong><span className="pn-dim">Pide margen al cliente con fecha</span></div>
      </section>
      <nav className="pn-pills" aria-label="Filtrar por tipo de cliente">
        {FILTERS.map(([k, l]) => <Link key={k} className="pn-pill" aria-current={k === tipo ? 'true' : undefined} href={q({ tipo: k })}>{l}</Link>)}
      </nav>
      {lista ? (
        <div className="pn-card"><div className="pn-scroll">
          <table className="pn-t" aria-label="Customs">
            <thead><tr><th scope="col">Encargo</th><th scope="col">Cliente</th><th scope="col">Fase</th><th scope="col">Evento</th><th scope="col">Importe</th><th scope="col">Movido</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <th scope="row"><Link className="pn-who" href={`/panel/customs/${c.id}`}><span>{c.title}</span><span className="pn-dim pn-mono">{customCode(c.number)}</span></Link></th>
                  <td className="pn-dim">{KIND_LABEL[c.customer.kind]} · {c.customer.name || c.customer.email}</td>
                  <td><span className={`pn-chip ${c.stage === 'cobrado' ? 'is-ok' : c.stage === 'perdido' ? '' : 'is-warn'}`}>{STAGE_LABEL[c.stage]}</span></td>
                  <td className="pn-dim">{c.event_label ? `${c.event_label} ${shortDate(c.event_date)}` : '—'}</td>
                  <td className="pn-mono">{euros(c.quote_cents)}</td>
                  <td className="pn-dim">{ago(c.stage_changed_at, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      ) : (
        <div className="pn-board">
          {BOARD.map((col) => {
            const tiles = list.filter((c) => col.stages.includes(c.stage));
            return (
              <section className="pn-col" key={col.key} aria-labelledby={`col-${col.key}`}>
                <header><h2 className="pn-m" id={`col-${col.key}`}>{col.label}</h2><span className="pn-m">{tiles.length}</span></header>
                {tiles.map((c) => {
                  const warn = attention(c, now);
                  return (
                    <Link key={c.id} href={`/panel/customs/${c.id}`} className="pn-card pn-tile">
                      {c.stage === 'solicitud' && now.getTime() - new Date(c.created_at).getTime() < 2 * 86_400_000 && <span className="pn-chip is-hot">Nuevo</span>}
                      {warn && <span className="pn-chip is-warn">{warn}</span>}
                      {c.stage === 'cobrado' && <span className="pn-chip is-ok">Cobrado</span>}
                      <strong>{c.title}</strong>
                      <span className="pn-dim" style={{ fontSize: 12 }}>{KIND_LABEL[c.customer.kind]} · {c.customer.name || c.customer.email}</span>
                      <footer>
                        <span className="pn-dim">{c.event_label ? `${c.event_label} ${shortDate(c.event_date)}` : '—'}</span>
                        <span className="pn-mono">{c.quote_cents == null ? '[Por presupuestar]' : euros(c.quote_cents)}</span>
                      </footer>
                      <span className="pn-m">{c.items_total ? `${c.items_done} de ${c.items_total} piezas` : ago(c.stage_changed_at, now)}</span>
                    </Link>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
      <p className="pn-dim">
        Perdidos este trimestre: {p.lostThisQuarter}{p.topLostReason ? ` · motivo más común «${p.topLostReason.toLowerCase()}»` : ''}. Los encargos perdidos se guardan en la ficha del cliente.
      </p>
    </>
  );
}
