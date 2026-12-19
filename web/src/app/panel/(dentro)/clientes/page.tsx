import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { ago, customerStats, euros, filterCustomers, KIND_LABEL, pct, SEGMENTS, segmentsOf } from '@/modules/crm/domain';
import { listCustomers } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Clientes' };

export default async function Clientes({ searchParams }: { searchParams: Promise<{ s?: string; q?: string; aviso?: string }> }) {
  await requireStaff('clientes');
  const { s = 'all', q = '', aviso } = await searchParams;
  const now = new Date();
  const all = await listCustomers();
  const seg = SEGMENTS.some((x) => x.key === s) ? s : 'all';
  const rows = filterCustomers(all, seg, q, now);
  const st = customerStats(all, now);
  const href = (k: string) => `/panel/clientes?s=${k}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">CRM · un email, una ficha</span>
          <h1>Clientes</h1>
          <p>Compras, customs y lista de espera de cada persona, juntos.</p>
        </div>
        <div className="pn-actions"><Link className="pn-btn is-main" href="/panel/clientes/nuevo">+ Añadir cliente</Link></div>
      </header>
      <Flash aviso={aviso} />
      <section aria-label="Resumen de clientes"><dl className="pn-kpis">
        <div className="pn-card pn-kpi"><dt className="pn-m">Clientes</dt><dd><strong>{st.total}</strong></dd><dd className="pn-dim">+{st.newThisMonth} este mes</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Repiten</dt><dd><strong>{pct(st.repeatBp)}</strong></dd><dd className="pn-dim">{st.repeaters} con 2 o más compras</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Valor medio</dt><dd><strong>{euros(st.avgSpentCents)}</strong></dd><dd className="pn-dim">Gastado por cliente que compra</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Aceptan correos</dt><dd><strong>{pct(st.consentBp)}</strong></dd><dd className="pn-dim">Solo a ellos se les escribe</dd></div>
      </dl></section>
      <div className="pn-inline is-spread">
        <nav className="pn-pills" aria-label="Segmentos">
          {SEGMENTS.map((x) => (
            <Link key={x.key} href={href(x.key)} className="pn-pill" aria-current={x.key === seg ? 'true' : undefined}>
              {x.label} · {filterCustomers(all, x.key, '', now).length}
            </Link>
          ))}
        </nav>
        <form role="search" className="pn-inline" action="/panel/clientes">
          <input type="hidden" name="s" value={seg} />
          <label className="pn-field"><span className="pn-m">Buscar</span>
            <input className="pn-in" type="search" name="q" defaultValue={q} placeholder="Nombre, email o etiqueta" />
          </label>
          <button className="pn-btn" type="submit">Buscar</button>
        </form>
      </div>
      <div className="pn-inline">
        <Link className="pn-btn" href={`/panel/clientes/correo?segmento=${seg}`}>Escribir a este segmento</Link>
        <span className="pn-dim pn-small">«{SEGMENTS.find((x) => x.key === seg)?.label}» · solo a quien dio permiso. No sale ningún correo: vista previa y borradores.</span>
      </div>
      <div className="pn-card">
        <div className="pn-scroll">
          <table className="pn-t" aria-label="Clientes">
            <thead><tr>
              <th scope="col">Cliente</th><th scope="col">Tipo</th><th scope="col">Compras</th><th scope="col">Gastado</th>
              <th scope="col">Último contacto</th><th scope="col">Etiquetas</th><th scope="col">Correos</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row"><Link className="pn-who" href={`/panel/clientes/${r.id}`}><span>{r.name || '—'}</span><span className="pn-dim">{r.email}</span></Link></th>
                  <td className="pn-dim">{KIND_LABEL[r.kind]}</td>
                  <td className="pn-mono">{r.orders_count}</td>
                  <td className="pn-mono">{euros(r.spent_cents)}</td>
                  <td className="pn-dim">{ago(r.last_contact_at, now)}</td>
                  <td><span className="pn-chips">
                    {segmentsOf(r, now).includes('vip') && !r.tags.some((t) => t.toLowerCase() === 'vip') && <span className="pn-chip is-ok">VIP</span>}
                    {r.tags.map((t) => <span className="pn-chip" key={t}>{t}</span>)}
                  </span></td>
                  <td className="pn-dim">{r.marketing_consent ? 'Sí' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <div className="pn-empty"><span className="pn-pin">Nadie</span><span className="pn-dim">Ningún cliente con ese filtro. Prueba con otro.</span></div>}
        </div>
      </div>
    </>
  );
}
