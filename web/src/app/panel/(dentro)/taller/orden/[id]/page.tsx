import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash } from '@/components/panel/Flash';
import { MoveAll, Origin, UrgencyChip, WorkOrderFields } from '@/components/panel/WorkParts';
import { shortDate } from '@/modules/crm/domain';
import { shortStamp } from '@/modules/orders/domain';
import { canSee, requireStaff } from '@/modules/panel/auth';
import { logTime, saveWorkOrder } from '@/modules/workshop/actions';
import { BOARD, canWriteWorkshop, duration, hrs, madridToday, PHASE_LABEL, PHASES, titleWithQty, workCode } from '@/modules/workshop/domain';
import { MAX_ENTRY_MINUTES } from '@/modules/workshop/forms';
import { getWorkOrder, getWorkshopOptions, workshopNow } from '@/modules/workshop/source';

export const metadata = { title: 'Orden de trabajo' };

export default async function Orden({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const me = await requireStaff('taller');
  const { id } = await params;
  const { aviso, error } = await searchParams;
  const o = await getWorkOrder(id);
  if (!o) notFound();
  const write = canWriteWorkshop(me.role);
  const now = workshopNow();
  const can = { pedidos: canSee(me.role, 'pedidos'), customs: canSee(me.role, 'customs'), market: canSee(me.role, 'market') };
  const staff = write ? (await getWorkshopOptions()).staff : [];
  const done = o.phase === 'hecho';
  const mine = o.my_timer?.work_order_id === o.id ? o.my_timer : null;
  const elsewhere = o.my_timer && !mine ? o.my_timer : null;
  const back = `orden:${o.id}`;
  const step = PHASES.indexOf(o.phase);
  const hidden = <><input type="hidden" name="id" value={o.id} /><input type="hidden" name="volver" value={back} /></>;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/taller">Taller</Link><span aria-hidden="true">/</span><span>{workCode(o.number)}</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">{workCode(o.number)} · orden de trabajo</span>
          <div className="pn-title-row">
            <h1>{titleWithQty(o)}</h1>
            <span className={`pn-chip ${done ? 'is-ok' : ''}`}>{PHASE_LABEL[o.phase]}</span>
            <UrgencyChip o={o} now={now} />
          </div>
          <span className="pn-stack-tight">
            <Origin o={o} can={can} />
            <span className="pn-dim pn-small">{o.due_date ? `Para el ${shortDate(o.due_date)}` : 'Sin fecha'}{o.assigned_name ? ` · va a ${o.assigned_name}` : ''}</span>
          </span>
        </div>
      </header>
      <Flash aviso={aviso} error={error} />

      <div className="pn-split">
        <div>
          <section className="pn-card" id="fichaje" aria-labelledby="fichaje-titulo">
            <div className="pn-card-head">
              <h2 id="fichaje-titulo">Fichaje</h2>
              <span className="pn-mono">{hrs(o.logged_minutes)} de {o.planned_minutes ? hrs(o.planned_minutes) : '— h'}</span>
            </div>
            {o.planned_minutes > 0 && (
              <div className="pn-meter pn-gap-bottom" aria-hidden="true">
                <span style={{ width: `${Math.min(100, Math.round((o.logged_minutes / o.planned_minutes) * 100))}%` }} className={o.logged_minutes > o.planned_minutes ? 'is-over' : ''} />
              </div>
            )}
            {done ? <p className="pn-dim pn-flat">Orden hecha: ya no se ficha en ella.</p> : !write ? null : (
              <div className="pn-col-form pn-gap">
                {mine ? (
                  <form action={logTime} className="pn-col-form pn-gap">
                    {hidden}<input type="hidden" name="accion" value="terminar" />
                    <p className="pn-note is-warn pn-flat" role="status">Estás fichando aquí desde el {shortStamp(mine.started_at)}.</p>
                    <div className="pn-inline">
                      <label className="pn-field pn-grow2"><span className="pn-m">Nota (opcional)</span><input className="pn-in" name="nota" maxLength={500} placeholder="Qué has hecho" /></label>
                      <label className="pn-field pn-narrow"><span className="pn-m">Minutos, si se te olvidó parar</span><input className="pn-in pn-mono" name="minutos" type="number" min={1} max={MAX_ENTRY_MINUTES} /></label>
                    </div>
                    <div><button className="pn-btn is-main" type="submit">Terminar</button></div>
                  </form>
                ) : elsewhere ? (
                  <p className="pn-note is-warn pn-flat">Estás fichando en <Link href={`/panel/taller/orden/${elsewhere.work_order_id}#fichaje`}>{workCode(elsewhere.number)} · {elsewhere.title}</Link>. Termínalo para empezar aquí.</p>
                ) : (
                  <form action={logTime}>
                    {hidden}<input type="hidden" name="accion" value="empezar" />
                    <button className="pn-btn is-main pn-wk-big" type="submit">Empezar a fichar</button>
                  </form>
                )}
                <details className="pn-wk-add">
                  <summary className="pn-btn">Apuntar horas a mano</summary>
                  <form action={logTime} className="pn-form pn-gap-top">
                    {hidden}<input type="hidden" name="accion" value="apuntar" />
                    <label className="pn-field"><span className="pn-m">Minutos</span><input className="pn-in pn-mono" name="minutos" type="number" min={1} max={MAX_ENTRY_MINUTES} required placeholder="90" /></label>
                    <label className="pn-field"><span className="pn-m">Día</span><input className="pn-in" name="dia" type="date" max={madridToday(now)} defaultValue={madridToday(now)} /></label>
                    <label className="pn-field is-wide"><span className="pn-m">Nota (opcional)</span><input className="pn-in" name="nota" maxLength={500} /></label>
                    <div className="is-wide"><button className="pn-btn" type="submit">Apuntar</button></div>
                  </form>
                </details>
              </div>
            )}
            <h3 className="pn-m pn-gap-top">Fichajes</h3>
            {o.entries.length ? (
              <div className="pn-scroll">
                <table className="pn-t is-narrow">
                  <thead><tr><th scope="col">Quién</th><th scope="col">Cuándo</th><th scope="col" className="pn-num">Tiempo</th><th scope="col">Nota</th></tr></thead>
                  <tbody>
                    {o.entries.map((e) => (
                      <tr key={e.id}>
                        <th scope="row">{e.staff_name ?? '—'}{e.mine ? <span className="pn-dim"> (tú)</span> : null}</th>
                        <td className="pn-mono pn-nowrap">{shortStamp(e.started_at)}</td>
                        <td className="pn-mono pn-num">{e.minutes == null ? <span className="pn-chip is-warn">En marcha</span> : duration(e.minutes)}</td>
                        <td className="pn-dim">{e.note ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pn-dim pn-small">Nadie ha fichado todavía. Ya llegará.</p>}
          </section>

          <section className="pn-card" aria-labelledby="fase">
            <h2 id="fase">Fase</h2>
            <ol className="pn-steps pn-gap-bottom">
              {BOARD.map((p, i) => (
                <li key={p} className={i < step ? 'is-done' : i === step ? 'is-now' : ''} aria-current={i === step ? 'step' : undefined}>{PHASE_LABEL[p]}</li>
              ))}
            </ol>
            {write ? <MoveAll o={o} back={back} /> : <p className="pn-dim pn-small">Solo el dueño y el taller la mueven.</p>}
          </section>
          {write && !done && (
            <section className="pn-card" id="editar" aria-labelledby="editar-titulo">
              <h2 id="editar-titulo">Datos y notas</h2>
              <form action={saveWorkOrder} className="pn-form">
                {hidden}
                <WorkOrderFields o={o} staff={staff} creating={false} />
                <div className="is-wide"><button className="pn-btn" type="submit">Guardar</button></div>
              </form>
            </section>
          )}
          {(!write || done) && o.notes && (
            <section className="pn-card" aria-labelledby="notas"><h2 id="notas">Notas</h2><p className="pn-pre pn-flat">{o.notes}</p></section>
          )}
        </div>

        <aside>
          <section className="pn-card" aria-labelledby="historial">
            <h2 id="historial">Historial</h2>
            {o.events.length ? (
              <ul className="pn-rows">
                {o.events.map((e, i) => (
                  <li className="pn-row" key={i}>
                    <span className="pn-mono pn-dim pn-when">{shortStamp(e.created_at)}</span>
                    <span>{e.body}{e.author ? <span className="pn-dim"> · {e.author}</span> : null}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="pn-dim pn-small pn-flat">Sin movimientos todavía.</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
