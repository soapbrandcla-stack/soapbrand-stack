import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash } from '@/components/panel/Flash';
import { addCustomerNote, forgetCustomer, saveCustomer, withdrawConsent } from '@/modules/crm/actions';
import { avgOrderCents, CONSENT_VIA, customCode, euros, initials, KIND_LABEL, segmentsOf, shortDate, STAGE_LABEL, type CustomerDetail } from '@/modules/crm/domain';
import { PREFS } from '@/modules/crm/forms';
import { getCustomer } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Ficha de cliente' };

const ORDER_STATUS: Record<string, [string, string]> = {
  paid: ['Pagado', 'is-warn'], preparing: ['Preparando', 'is-warn'], needs_attention: ['A revisar', 'is-hot'], shipped: ['Enviado', ''], delivered: ['Entregado', 'is-ok'],
  refunded: ['Reembolsado', ''], expired: ['Caducado', ''], cancelled: ['Cancelado', ''],
};

type Line = { at: string; kind: 'ped' | 'cus' | 'act'; label: string; chip: string; text: React.ReactNode; amount: string };

function timeline(c: CustomerDetail): Line[] {
  const lines: Line[] = [
    ...c.orders.map((o) => ({ at: o.created_at, kind: 'ped' as const, label: 'Pedido', chip: ORDER_STATUS[o.status]?.[1] ?? '',
      text: <><Link href={`/panel/pedidos/${o.number}`}>#{o.number}</Link> · {o.lines || 'pedido'} · {(ORDER_STATUS[o.status]?.[0] ?? o.status).toLowerCase()}</>, amount: euros(o.total_cents) })),
    ...c.customs.map((x) => ({ at: x.created_at, kind: 'cus' as const, label: 'Custom', chip: x.stage === 'cobrado' ? 'is-ok' : x.stage === 'perdido' ? '' : 'is-warn',
      text: <Link href={`/panel/customs/${x.id}`}>{customCode(x.number)} · {x.title} · {STAGE_LABEL[x.stage].toLowerCase()}</Link>, amount: euros(x.quote_cents) })),
    ...c.waitlist.map((w) => ({ at: w.created_at, kind: 'act' as const, label: 'Lista', chip: '', text: `Se apunta a ${w.drop}`, amount: '' })),
    ...c.notes.map((n) => ({ at: n.created_at, kind: 'act' as const, label: 'Nota', chip: '', text: `${n.body}${n.author ? ` — ${n.author}` : ''}`, amount: '' })),
  ];
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

export default async function Cliente({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; aviso?: string; error?: string }> }) {
  const me = await requireStaff('clientes');
  const { id } = await params;
  const { tab = 'all', aviso, error } = await searchParams;
  const c = await getCustomer(id);
  if (!c) notFound();
  const now = new Date();
  const items = timeline(c).filter((l) => tab === 'all' || l.kind === tab);
  const segs = segmentsOf(c, now);
  const prefs = Object.entries(c.preferences ?? {});
  const prefRows = [...prefs, ...Array.from({ length: Math.max(0, Math.min(3, PREFS.keys - prefs.length)) }, () => ['', ''] as [string, string])];
  const tabs: [string, string][] = [['all', 'Actividad'], ['ped', 'Pedidos'], ['cus', 'Customs']];
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/clientes">Clientes</Link><span aria-hidden="true">/</span><span>{c.name || c.email}</span></nav>
      <header className="pn-head">
        <div className="pn-who-head">
          <span className="pn-avatar is-big" aria-hidden="true">{initials(c.name, c.email)}</span>
          <div className="pn-stack">
            <h1>{c.name || c.email}</h1>
            <span className="pn-dim">{[c.email, c.phone, c.city].filter(Boolean).join(' · ')}</span>
            <span className="pn-chips">
              <span className="pn-chip">{KIND_LABEL[c.kind]}</span>
              {segs.includes('rep') && <span className="pn-chip is-ok">Repite</span>}
              {segs.includes('sleep') && <span className="pn-chip is-warn">Dormido</span>}
              {c.tags.map((t) => <span key={t} className="pn-chip">{t}</span>)}
            </span>
          </div>
        </div>
        {!c.anonymized && (
          <div className="pn-actions">
            <a className="pn-btn" href={`mailto:${c.email}`}>Escribir</a>
            <Link className="pn-btn is-main" href={`/panel/customs/nuevo?cliente=${c.id}`}>Crear custom</Link>
          </div>
        )}
      </header>
      <Flash aviso={aviso} error={error} />
      <section aria-label="Resumen del cliente"><dl className="pn-kpis">
        <div className="pn-card pn-kpi"><dt className="pn-m">Gastado</dt><dd><strong>{euros(c.spent_cents)}</strong></dd><dd className="pn-dim">Tienda + customs cobrados</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Compras</dt><dd><strong>{c.orders_count}</strong></dd><dd className="pn-dim">{c.customs_count} custom{c.customs_count === 1 ? '' : 's'}</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Ticket medio</dt><dd><strong>{euros(avgOrderCents(c.orders))}</strong></dd><dd className="pn-dim">En la tienda</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Cliente desde</dt><dd><strong>{shortDate(c.created_at)}</strong></dd><dd className="pn-dim">{c.source ?? '—'}</dd></div>
      </dl></section>
      <div className="pn-split">
        <section className="pn-card" aria-label="Historial">
          <nav className="pn-pills" aria-label="Filtrar historial">
            {tabs.map(([k, l]) => <Link key={k} className="pn-pill" aria-current={k === tab ? 'true' : undefined} href={`/panel/clientes/${c.id}?tab=${k}`}>{l}</Link>)}
          </nav>
          {items.length > 0 && (
            <ol className="pn-rows">
              {items.map((i, n) => (
                <li className="pn-row" key={n}>
                  <time className="pn-mono pn-dim pn-when" dateTime={i.at}>{shortDate(i.at)}</time>
                  <span className={`pn-chip ${i.chip}`}>{i.label}</span>
                  <span>{i.text}</span>
                  <span className="pn-mono pn-end">{i.amount}</span>
                </li>
              ))}
            </ol>
          )}
          {!items.length && <div className="pn-empty"><span className="pn-pin">Todavía nada</span><span className="pn-dim">{tab === 'cus' ? 'Aún no nos ha pedido nada a medida. Paciencia.' : 'Sin movimientos por aquí.'}</span></div>}
        </section>
        <aside>
          <section className="pn-card" aria-labelledby="pref">
            <h2 id="pref">Preferencias</h2>
            {prefs.length ? (
              <dl className="pn-pairs">
                {prefs.map(([k, v]) => <div key={k}><dt className="pn-dim">{k}</dt><dd>{v}</dd></div>)}
              </dl>
            ) : <p className="pn-dim pn-flat">Sin apuntar.</p>}
          </section>
          <section className="pn-card" aria-labelledby="cons">
            <h2 id="cons">Consentimientos</h2>
            <dl className="pn-pairs">
              <div><dt className="pn-dim">Correos</dt><dd>{c.marketing_consent ? `Sí · ${shortDate(c.consent_at)}` : 'No'}</dd></div>
              <div><dt className="pn-dim">Lista de espera</dt><dd>{c.waitlist.map((w) => w.drop).join(', ') || '—'}</dd></div>
            </dl>
            {c.consents.length > 0 && (
              <ol className="pn-consents" aria-label="Historial de consentimiento">
                {c.consents.map((k, i) => (
                  <li key={i}><time dateTime={k.at}>{shortDate(k.at)}</time> · {k.granted ? 'Lo da' : 'Lo retira'} · {k.source}<br /><span className="pn-dim">{k.wording}</span></li>
                ))}
              </ol>
            )}
            {c.marketing_consent && !c.anonymized && (
              <form action={withdrawConsent} className="pn-inline pn-gap-top">
                <input type="hidden" name="id" value={c.id} />
                <label className="pn-field"><span className="pn-m">Lo pidió por</span>
                  <select className="pn-in" name="via" defaultValue="correo">{CONSENT_VIA.map((v) => <option key={v} value={v}>{v}</option>)}</select>
                </label>
                <button className="pn-btn" type="submit">Retirar consentimiento</button>
              </form>
            )}
            <p className="pn-dim pn-small pn-gap-top">Si pide borrar sus datos, se anonimizan sus pedidos y customs y se conservan los importes el tiempo legal.</p>
          </section>
          {!c.anonymized && (
            <>
              <section className="pn-card" aria-labelledby="notas">
                <h2 id="notas">Notas del equipo</h2>
                <form action={addCustomerNote} className="pn-field">
                  <input type="hidden" name="id" value={c.id} />
                  <label className="pn-field"><span className="pn-m">Nueva nota</span><textarea className="pn-in" name="nota" rows={2} maxLength={4000} required /></label>
                  <button className="pn-btn" type="submit">Añadir nota</button>
                </form>
              </section>
              <details className="pn-card">
                <summary className="pn-m">Editar datos</summary>
                <form action={saveCustomer} className="pn-form pn-gap-top">
                  <input type="hidden" name="id" value={c.id} />
                  <label className="pn-field"><span className="pn-m">Nombre</span><input className="pn-in" name="nombre" defaultValue={c.name} maxLength={120} /></label>
                  <label className="pn-field"><span className="pn-m">Teléfono</span><input className="pn-in" name="telefono" defaultValue={c.phone ?? ''} maxLength={30} /></label>
                  <label className="pn-field"><span className="pn-m">Ciudad</span><input className="pn-in" name="ciudad" defaultValue={c.city ?? ''} maxLength={120} /></label>
                  <label className="pn-field"><span className="pn-m">Tipo</span>
                    <select className="pn-in" name="tipo" defaultValue={c.kind}>
                      <option value="particular">Particular</option><option value="artista">Artista o agencia</option><option value="empresa">Empresa o evento</option>
                    </select>
                  </label>
                  <label className="pn-field is-wide"><span className="pn-m">Etiquetas</span><input className="pn-in" name="etiquetas" defaultValue={c.tags.join(', ')} /></label>
                  <fieldset className="pn-fieldset is-wide">
                    <legend className="pn-m">Preferencias</legend>
                    <p className="pn-dim pn-small">Talla, colores, cómo paga… Hasta {PREFS.keys}. Para quitar una, vacía la fila.</p>
                    {prefRows.map(([k, v], i) => (
                      <div className="pn-inline" key={i}>
                        <input className="pn-in pn-grow" name={`pref_clave_${i}`} defaultValue={k} placeholder="Qué" aria-label={`Preferencia ${i + 1}`} maxLength={PREFS.key} />
                        <input className="pn-in pn-grow2" name={`pref_valor_${i}`} defaultValue={v} placeholder="Cuál" aria-label={`Valor de la preferencia ${i + 1}`} maxLength={PREFS.value} />
                      </div>
                    ))}
                  </fieldset>
                  <div className="is-wide"><button className="pn-btn is-main" type="submit">Guardar</button></div>
                </form>
              </details>
              {me.role === 'dueno' && (
                <details className="pn-card">
                  <summary className="pn-m">Borrar sus datos (derecho de supresión)</summary>
                  <form action={forgetCustomer} className="pn-field pn-gap-top">
                    <input type="hidden" name="id" value={c.id} />
                    <p className="pn-dim pn-small">No se puede deshacer. Borra nombre, email, teléfono, dirección, notas, lista de espera y el texto de sus customs (briefing, conversación, conceptos y piezas). Los importes se quedan para las facturas.</p>
                    <label className="pn-field"><span className="pn-m">Escribe BORRAR para confirmar</span><input className="pn-in" name="confirmar" autoComplete="off" /></label>
                    <button className="pn-btn" type="submit">Borrar datos personales</button>
                  </form>
                </details>
              )}
            </>
          )}
        </aside>
      </div>
    </>
  );
}
