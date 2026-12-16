import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash } from '@/components/panel/Flash';
import { addCustomerNote, forgetCustomer, saveCustomer, withdrawConsent } from '@/modules/crm/actions';
import { CONSENT_VIA, customCode, euros, initials, KIND_LABEL, segmentsOf, shortDate, STAGE_LABEL, type CustomerDetail } from '@/modules/crm/domain';
import { PREFS } from '@/modules/crm/forms';
import { getCustomer } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Ficha de cliente' };

const ORDER_STATUS: Record<string, [string, string]> = {
  paid: ['Por preparar', 'is-warn'], needs_attention: ['A revisar', 'is-hot'], shipped: ['Enviado', ''], delivered: ['Entregado', 'is-ok'],
  refunded: ['Reembolsado', ''], expired: ['Caducado', ''], cancelled: ['Cancelado', ''],
};

type Line = { at: string; kind: 'ped' | 'cus' | 'act'; label: string; chip: string; text: React.ReactNode; amount: string };

function timeline(c: CustomerDetail): Line[] {
  const lines: Line[] = [
    ...c.orders.map((o) => ({ at: o.created_at, kind: 'ped' as const, label: 'Pedido', chip: ORDER_STATUS[o.status]?.[1] ?? '',
      text: `#${o.number} · ${o.lines || 'pedido'} · ${(ORDER_STATUS[o.status]?.[0] ?? o.status).toLowerCase()}`, amount: euros(o.total_cents) })),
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
        <div style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <span className="pn-avatar is-big" aria-hidden="true">{initials(c.name, c.email)}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
      <section className="pn-kpis" aria-label="Resumen del cliente">
        <div className="pn-card pn-kpi"><span className="pn-m">Gastado</span><strong>{euros(c.spent_cents)}</strong><span className="pn-dim">Tienda + customs cobrados</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">Compras</span><strong>{c.orders_count}</strong><span className="pn-dim">{c.customs_count} custom{c.customs_count === 1 ? '' : 's'}</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">Ticket medio</span><strong>{c.orders_count ? euros(Math.round(c.orders.filter((o) => ['paid', 'shipped', 'delivered'].includes(o.status)).reduce((a, o) => a + o.total_cents, 0) / c.orders_count)) : '—'}</strong><span className="pn-dim">En la tienda</span></div>
        <div className="pn-card pn-kpi"><span className="pn-m">Cliente desde</span><strong>{shortDate(c.created_at)}</strong><span className="pn-dim">{c.source ?? '—'}</span></div>
      </section>
      <div className="pn-split">
        <section className="pn-card" aria-label="Historial">
          <nav className="pn-pills" aria-label="Filtrar historial">
            {tabs.map(([k, l]) => <Link key={k} className="pn-pill" aria-current={k === tab ? 'true' : undefined} href={`/panel/clientes/${c.id}?tab=${k}`}>{l}</Link>)}
          </nav>
          {items.map((i, n) => (
            <div className="pn-row" key={n}>
              <span className="pn-mono pn-dim" style={{ minWidth: 56 }}>{shortDate(i.at)}</span>
              <span className={`pn-chip ${i.chip}`}>{i.label}</span>
              <span>{i.text}</span>
              <span className="pn-mono pn-end">{i.amount}</span>
            </div>
          ))}
          {!items.length && <div className="pn-empty"><span className="pn-pin">Todavía nada</span><span className="pn-dim">{tab === 'cus' ? 'Aún no nos ha pedido nada a medida. Paciencia.' : 'Sin movimientos por aquí.'}</span></div>}
        </section>
        <aside>
          <section className="pn-card" aria-labelledby="pref">
            <h2 id="pref">Preferencias</h2>
            <div className="pn-pairs">
              {prefs.length ? prefs.map(([k, v]) => <div key={k}><span className="pn-dim">{k}</span><span>{v}</span></div>) : <span className="pn-dim">Sin apuntar.</span>}
            </div>
          </section>
          <section className="pn-card" aria-labelledby="cons">
            <h2 id="cons">Consentimientos</h2>
            <div className="pn-pairs">
              <div><span className="pn-dim">Correos</span><span>{c.marketing_consent ? `Sí · ${shortDate(c.consent_at)}` : 'No'}</span></div>
              <div><span className="pn-dim">Lista de espera</span><span>{c.waitlist.map((w) => w.drop).join(', ') || '—'}</span></div>
            </div>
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
            <p className="pn-dim" style={{ fontSize: 13, margin: '12px 0 0' }}>Si pide borrar sus datos, se anonimizan sus pedidos y customs y se conservan los importes el tiempo legal.</p>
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
                <summary className="pn-m" style={{ cursor: 'pointer' }}>Editar datos</summary>
                <form action={saveCustomer} className="pn-form" style={{ marginTop: 14 }}>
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
                  <summary className="pn-m" style={{ cursor: 'pointer' }}>Borrar sus datos (derecho de supresión)</summary>
                  <form action={forgetCustomer} className="pn-field" style={{ marginTop: 14 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <p className="pn-dim" style={{ margin: 0, fontSize: 13 }}>No se puede deshacer. Borra nombre, email, teléfono, dirección, notas, lista de espera y el texto de sus customs (briefing, conversación, conceptos y piezas). Los importes se quedan para las facturas.</p>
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
