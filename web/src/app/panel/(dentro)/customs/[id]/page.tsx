import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CopyButton } from '@/components/panel/CopyButton';
import { Flash } from '@/components/panel/Flash';
import { addCustomNote, createCustomPaymentLink, deactivateCustomPaymentLink, moveCustom, saveCustom } from '@/modules/crm/actions';
import {
  attention, customCode, depositPlan, euros, fmtHours, ITEM_STATUS_LABEL, KIND_LABEL, nextStage, pct, profitability, shortDate,
  STAGE_LABEL, STAGES, type CustomItem, type ItemStatus, type Stage,
} from '@/modules/crm/domain';
import { moneyText, PAYMENT_KIND_LABEL, type PaymentDue, type PaymentLinkRow } from '@/modules/crm/payment-link';
import { getCustom, getPaymentLinks } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';
import { PHASE_LABEL, workCode, type Phase } from '@/modules/workshop/domain';

export const metadata = { title: 'Custom' };

const EVENT_LABEL = { nota: 'Nota', correo: 'Correo', fase: 'Fase', pago: 'Pago', web: 'Web' } as const;
const eurIn = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, ''));

export default async function Custom({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; error?: string; fase?: string }> }) {
  await requireStaff('customs');
  const { id } = await params;
  const { aviso, error, fase } = await searchParams;
  // Desde el tablero, soltar en «Perdido» trae aquí con la fase ya elegida: falta el motivo.
  const toLost = fase === 'perdido';
  const c = await getCustom(id);
  if (!c) notFound();
  const { due, links } = await getPaymentLinks(c.id);
  const now = new Date();
  const warn = attention(c, now);
  const next = nextStage(c.stage);
  const prof = profitability(c);
  const closed = c.stage === 'cobrado';
  const gone = c.customer.anonymized;
  const readOnly = closed || gone;
  const quoteLocked = c.stage === 'entregado' || closed;
  const { depositCents: deposit, pendingCents: pending } = depositPlan(c);
  const quoteRows = [...c.quote_lines, ...Array.from({ length: 3 }, () => ({ concept: '', cents: null as number | null }))];
  const itemRows: CustomItem[] = [...c.items, ...Array.from({ length: 2 }, () => ({ name: '', status: 'cola' as ItemStatus, hours_planned: 0, hours_real: 0, material_cents: 0 }))];
  const hidden = (
    <>
      <input type="hidden" name="id" value={c.id} />
    </>
  );
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/customs">Customs</Link><span aria-hidden="true">/</span><span>{customCode(c.number)}</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-chips">
            {warn && <span className="pn-chip is-warn">{warn}</span>}
            {c.stage === 'perdido' && <span className="pn-chip">Perdido · {c.lost_reason}</span>}
            {c.confidential_until && new Date(c.confidential_until) > now && <span className="pn-chip is-hot">Confidencial hasta el {shortDate(c.confidential_until)}</span>}
          </span>
          <h1>{c.title}</h1>
          <span className="pn-dim">{customCode(c.number)} · {KIND_LABEL[c.customer.kind]} · abierto el {shortDate(c.created_at)}</span>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href={`/panel/customs/${c.id}/presupuesto`}>Presupuesto PDF</Link>
          {due && !gone && (
            <form action={createCustomPaymentLink}>{hidden}<button className="pn-btn" type="submit">Enviar enlace de pago</button></form>
          )}
          {next && (
            <form action={moveCustom}>{hidden}<input type="hidden" name="fase" value={next} />
              <button className="pn-btn is-main" type="submit">{c.stage === 'perdido' ? 'Reabrir como solicitud' : `Pasar a «${STAGE_LABEL[next]}»`}</button>
            </form>
          )}
        </div>
      </header>
      <Flash aviso={aviso} error={error} />
      <ol className="pn-steps" aria-label="Fases del encargo">
        {STAGES.map((s, i) => {
          const at = STAGES.indexOf(c.stage as (typeof STAGES)[number]);
          const cls = c.stage === s ? 'is-now' : at > i ? 'is-done' : '';
          return <li key={s} className={`pn-m ${cls}`} aria-current={c.stage === s ? 'step' : undefined}><span aria-hidden="true">{at > i ? '✓ ' : c.stage === s ? '● ' : ''}</span>{STAGE_LABEL[s]}</li>;
        })}
      </ol>
      <div className="pn-split">
        <div>
          <section className="pn-card" aria-labelledby="brief">
            <h2 id="brief">Briefing</h2>
            <dl className="pn-kpis pn-gap-bottom">
              <div className="pn-kpi"><dt className="pn-m">Evento</dt><dd>{c.event_label ?? '—'}</dd></div>
              <div className="pn-kpi"><dt className="pn-m">Fecha</dt><dd>{shortDate(c.event_date)}</dd></div>
              <div className="pn-kpi"><dt className="pn-m">Entrega</dt><dd>{shortDate(c.due_date)}</dd></div>
              <div className="pn-kpi"><dt className="pn-m">Lo que dijo que gastaría</dt><dd>{c.budget_hint ?? '—'}</dd></div>
            </dl>
            <p className="pn-pre pn-flat">{c.brief || <span className="pn-dim">Sin briefing todavía.</span>}</p>
            {!readOnly && <details className="pn-gap-top">
              <summary className="pn-m">Editar datos del encargo</summary>
              <form action={saveCustom} className="pn-form pn-gap-top">
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="parte" value="datos" />
                <label className="pn-field is-wide"><span className="pn-m">Título</span><input className="pn-in" name="titulo" defaultValue={c.title} maxLength={160} required /></label>
                <label className="pn-field"><span className="pn-m">Evento</span><input className="pn-in" name="evento" defaultValue={c.event_label ?? ''} maxLength={120} /></label>
                <label className="pn-field"><span className="pn-m">Fecha del evento</span><input className="pn-in" type="date" name="fecha_evento" defaultValue={c.event_date ?? ''} /></label>
                <label className="pn-field"><span className="pn-m">Entrega</span><input className="pn-in" type="date" name="entrega" defaultValue={c.due_date ?? ''} /></label>
                <label className="pn-field"><span className="pn-m">Confidencial hasta</span><input className="pn-in" type="date" name="confidencial" defaultValue={c.confidential_until ?? ''} /></label>
                <label className="pn-field"><span className="pn-m">Señal (€)</span><input className="pn-in" name="senal" inputMode="decimal" defaultValue={eurIn(c.deposit_cents)} placeholder="50 % si lo dejas vacío" /></label>
                <label className="pn-field is-wide"><span className="pn-m">Briefing</span><textarea className="pn-in" name="briefing" rows={5} defaultValue={c.brief} maxLength={8000} /></label>
                <div className="is-wide"><button className="pn-btn is-main" type="submit">Guardar datos</button></div>
              </form>
            </details>}
          </section>

          <section className="pn-card" aria-labelledby="piezas">
            <h2 id="piezas">Piezas del encargo</h2>
            <form action={saveCustom}>
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="parte" value="piezas" />
              <fieldset className="pn-fieldset" disabled={readOnly}>
              <legend className="tk-sr">Piezas</legend>
              <div className="pn-scroll">
                <table className="pn-t">
                  <thead><tr><th scope="col">Pieza</th><th scope="col">Taller</th><th scope="col">Horas previstas</th><th scope="col">Horas reales</th><th scope="col">Material (€)</th></tr></thead>
                  <tbody>
                    {itemRows.map((it, i) => (
                      <tr key={i}>
                        <td>
                          {it.id && <input type="hidden" name={`pieza_id_${i}`} value={it.id} />}
                          <input className="pn-in is-name" name={`pieza_${i}`} defaultValue={it.name} aria-label={`Pieza ${i + 1}`} maxLength={160} />
                        </td>
                        <td>
                          <select className="pn-in" name={`estado_${i}`} defaultValue={it.status} aria-label={`Estado de la pieza ${i + 1}`} disabled={it.workshop}
                            title={it.workshop ? 'Lo pone el Taller con sus órdenes de trabajo' : undefined}>
                            {(Object.keys(ITEM_STATUS_LABEL) as ItemStatus[]).map((s) => <option key={s} value={s}>{ITEM_STATUS_LABEL[s]}</option>)}
                          </select>
                        </td>
                        <td><input className="pn-in" name={`previstas_${i}`} inputMode="decimal" defaultValue={it.name ? String(it.hours_planned) : ''} aria-label={`Horas previstas ${i + 1}`} /></td>
                        <td><input className="pn-in" name={`reales_${i}`} inputMode="decimal" defaultValue={it.name ? String(it.hours_real) : ''} readOnly={it.workshop}
                          aria-label={`Horas reales ${i + 1}${it.workshop ? ', fichadas en el Taller' : ''}`} /></td>
                        <td><input className="pn-in" name={`material_${i}`} inputMode="decimal" defaultValue={it.name ? eurIn(it.material_cents) : ''} aria-label={`Material ${i + 1}`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {readOnly
                ? <p className="pn-dim pn-small">{gone ? 'Cliente borrado: el encargo ya no se edita.' : 'Encargo cobrado: cerrado.'}</p>
                : <p className="pn-dim pn-small">Para quitar una pieza, borra su nombre. Las filas vacías no se guardan.</p>}
              {(c.work_orders?.length ?? 0) > 0 && (
                <p className="pn-dim pn-small">
                  En el Taller: {c.work_orders!.map((w) => `${workCode(w.number)} ${w.title} (${PHASE_LABEL[w.phase as Phase] ?? w.phase})`).join(' · ')}.
                  Las piezas con órdenes toman su estado y sus horas reales de lo fichado{Number(c.workshop_hours_unassigned ?? 0) > 0 ? `; ${fmtHours(Number(c.workshop_hours_unassigned))} más fichadas en órdenes del encargo sin pieza cuentan en la rentabilidad` : ''}.
                </p>
              )}
              {!readOnly && <button className="pn-btn" type="submit">Guardar piezas</button>}
              </fieldset>
            </form>
          </section>

          <section className="pn-card" aria-labelledby="conv">
            <h2 id="conv">Conversación</h2>
            {!gone && (
              <form action={addCustomNote} className="pn-inline">
                <input type="hidden" name="id" value={c.id} />
                <label className="pn-field pn-grow-max"><span className="pn-m">Añadir nota o pegar correo</span><textarea className="pn-in" name="nota" rows={2} maxLength={8000} required /></label>
                <label className="pn-field pn-narrow"><span className="pn-m">Tipo</span>
                  <select className="pn-in" name="tipo" defaultValue="nota"><option value="nota">Nota</option><option value="correo">Correo</option><option value="pago">Pago</option></select>
                </label>
                <button className="pn-btn" type="submit">Añadir</button>
              </form>
            )}
            <ol className="pn-rows">
              {c.events.map((e, i) => (
                <li className="pn-row" key={i}>
                  <time className="pn-mono pn-dim pn-when" dateTime={e.created_at}>{shortDate(e.created_at)}</time>
                  <span className="pn-chip">{EVENT_LABEL[e.kind]}</span>
                  <span className="pn-pre">{e.body}{e.author ? <span className="pn-dim"> — {e.author}</span> : null}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside>
          <section className="pn-card" aria-labelledby="cli">
            <div className="pn-card-head"><h2 id="cli">Cliente</h2><Link href={`/panel/clientes/${c.customer.id}`} className="pn-m">Ver ficha</Link></div>
            <div className="pn-stack">
              <span>{c.customer.name || '—'}</span>
              <span className="pn-dim">{c.customer.email}</span>
              <span className="pn-chips"><span className="pn-chip">{KIND_LABEL[c.customer.kind]}</span>{c.customer.tags.map((t) => <span className="pn-chip" key={t}>{t}</span>)}</span>
            </div>
          </section>

          <section className="pn-card" aria-labelledby="presu">
            <h2 id="presu">{c.stage === 'solicitud' || c.stage === 'briefing' ? 'Presupuesto' : 'Presupuesto aceptado'}</h2>
            <dl className="pn-pairs">
              {c.quote_lines.map((l, i) => <div key={i}><dt className="pn-dim">{l.concept}</dt><dd className="pn-mono">{euros(l.cents)}</dd></div>)}
              <div className="is-total"><dt>Total IVA incl.</dt><dd className="pn-mono">{euros(c.quote_cents)}</dd></div>
              {c.quote_cents != null && <div><dt className="pn-dim">Señal{c.deposit_paid_at ? ` cobrada ${shortDate(c.deposit_paid_at)}` : ''}</dt><dd className="pn-mono">{euros(deposit)}</dd></div>}
              {pending != null && <div><dt className="pn-dim">Pendiente</dt><dd className="pn-mono">{euros(pending)}</dd></div>}
            </dl>
            {!quoteLocked && !readOnly && (
              <details className="pn-gap-top">
                <summary className="pn-m">Editar líneas</summary>
                <form action={saveCustom} className="pn-col-form pn-gap-top">
                  <input type="hidden" name="id" value={c.id} /><input type="hidden" name="parte" value="presupuesto" />
                  {quoteRows.map((l, i) => (
                    <div className="pn-inline" key={i}>
                      <input className="pn-in pn-grow2" name={`concepto_${i}`} defaultValue={l.concept} placeholder="Concepto" aria-label={`Concepto ${i + 1}`} maxLength={160} />
                      <input className="pn-in pn-grow" name={`importe_${i}`} defaultValue={eurIn(l.cents)} placeholder="€" inputMode="decimal" aria-label={`Importe ${i + 1}`} />
                    </div>
                  ))}
                  <button className="pn-btn" type="submit">Guardar presupuesto</button>
                </form>
              </details>
            )}
          </section>

          <section className="pn-card" aria-labelledby="cobro">
            <h2 id="cobro">Cobro por enlace</h2>
            {due
              ? <p className="pn-small">Toca cobrar: <strong>{PAYMENT_KIND_LABEL[due.kind]} · <span className="pn-mono">{euros(due.amountCents)}</span></strong>.
                  {gone ? ' Cliente borrado: no se crean enlaces nuevos.' : ' «Enviar enlace de pago» lo crea (o te da el vigente de ese importe).'}</p>
              : <p className="pn-dim pn-small">{c.quote_cents == null ? 'Sin precio no hay enlace de pago.' : 'Nada pendiente de cobrar por enlace.'}</p>}
            {links.some((l) => l.review) && (
              <p className="pn-note is-warn pn-small pn-gap-top">Hay un cobro por enlace a revisar (abajo). Míralo antes de crear otro enlace o de mover el encargo.</p>
            )}
            <p className="pn-dim pn-xsmall pn-gap-top">Stripe en modo prueba. No se manda ningún correo: copia el enlace y pásaselo al cliente. Paga con tarjeta, Link o PayPal; el cobro se apunta solo al llegar el aviso de Stripe.</p>
            {links.length > 0 && (
              <ul className="pn-links">
                {links.map((l) => <PaymentLinkItem key={l.id} link={l} id={c.id} due={due} />)}
              </ul>
            )}
          </section>

          <section className="pn-card" aria-labelledby="rent">
            <h2 id="rent">Rentabilidad real</h2>
            <dl className="pn-pairs">
              <div><dt className="pn-dim">Horas reales vs previstas</dt><dd className="pn-mono">{fmtHours(prof.hoursReal)} / {fmtHours(prof.hoursPlanned)}</dd></div>
              <div><dt className="pn-dim">Coste hasta hoy</dt><dd className="pn-mono">{euros(prof.costCents)}</dd></div>
              <div><dt className="pn-dim">Margen previsto</dt><dd className="pn-mono">{pct(prof.marginBp)}</dd></div>
              <div><dt className="pn-dim">Margen real hasta hoy</dt><dd className="pn-mono">{pct(prof.realMarginBp)}</dd></div>
            </dl>
            <p className="pn-dim pn-small pn-gap-top">
              {prof.overrun.length ? `Se pasaron: ${prof.overrun.join(', ')}. Si vuelve a pasar, sube la tarifa de confección.` : `Taller a ${euros(c.workshop_rate_cents)}/h. Margen sobre el precio sin IVA y con la comisión de pago estimada restada, igual que en Finanzas; el envío no resta (sin dato).`}
            </p>
          </section>

          {!closed && (
            <section className="pn-card" aria-labelledby="mover">
              <h2 id="mover">Mover</h2>
              <form action={moveCustom} className="pn-field">
                {hidden}
                <label className="pn-field"><span className="pn-m">A la fase</span>
                  <select className="pn-in" name="fase" defaultValue={toLost ? 'perdido' : c.stage}>
                    {([...STAGES, 'perdido'] as Stage[]).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                  </select>
                </label>
                <label className="pn-field"><span className="pn-m">Motivo (si se pierde)</span><input className="pn-in" name="motivo" maxLength={300} placeholder="Presupuesto alto, fechas…" autoFocus={toLost} /></label>
                {toLost && <p className="pn-dim pn-small">Para darlo por perdido, apunta el motivo y pulsa «Mover».</p>}
                <button className="pn-btn" type="submit">Mover</button>
              </form>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

/** Un enlace de pago: vigente (copiar y desactivar), pagado (lo que dice Stripe) o desactivado. */
function PaymentLinkItem({ link: l, id, due }: { link: PaymentLinkRow; id: string; due: PaymentDue | null }) {
  const live = l.active && !l.paid_at;
  // Vigente pero de otro importe o tipo (cambió el precio o la señal, o ya no hay nada que cobrar).
  const stale = live && (!due || due.kind !== l.kind || due.amountCents !== l.amount_cents);
  const state = l.review ? { label: 'A revisar', cls: 'is-hot' } : l.paid_at ? { label: 'Pagado', cls: 'is-ok' }
    : stale ? { label: 'Ya no toca · desactívalo', cls: 'is-hot' } : live ? { label: 'Vigente', cls: 'is-warn' } : { label: 'Desactivado', cls: '' };
  return (
    <li className="pn-link">
      <div className="pn-card-head">
        <span>{PAYMENT_KIND_LABEL[l.kind]} · <span className="pn-mono">{euros(l.amount_cents)}</span></span>
        <span className={`pn-chip ${state.cls}`}>{state.label}</span>
      </div>
      <span className="pn-dim pn-xsmall">
        Creado el {shortDate(l.created_at)} por {l.created_by ?? '—'}
        {l.paid_at && (l.review === 'divisa'
          ? ` · pagado el ${shortDate(l.paid_at)} en otra divisa: ${moneyText(l.paid_currency, l.paid_amount)}. Revísalo en Stripe: no se ha apuntado la señal ni cambiado la fase.`
          : ` · pagado el ${shortDate(l.paid_at)}: ${euros(l.paid_cents)} (lo dice Stripe${l.paid_currency && l.paid_currency !== 'eur' ? `; el cliente pagó ${moneyText(l.paid_currency, l.paid_amount)}` : ''})`)}
        {l.review === 'fase' && ' · el cobro está apuntado, pero el encargo no ha podido cambiar de fase: revísalo y muévelo a mano.'}
        {l.refunded_cents > 0 && ` · reembolsado en Stripe: ${euros(l.refunded_cents)} (revisa la señal y lo pendiente)`}
        {l.deactivated_at && ` · desactivado el ${shortDate(l.deactivated_at)} por ${l.deactivated_by ?? '—'}`}
      </span>
      {live && (
        <>
          <label className="pn-field"><span className="pn-m">Enlace</span><input className="pn-in pn-mono" readOnly value={l.url} /></label>
          <div className="pn-actions">
            <CopyButton text={l.url} label="Copiar enlace" />
            <form action={deactivateCustomPaymentLink}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="enlace" value={l.id} />
              <button className="pn-btn" type="submit">Desactivar</button>
            </form>
          </div>
        </>
      )}
    </li>
  );
}
