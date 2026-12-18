import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { UrgencyChip } from '@/components/panel/WorkParts';
import { shortStamp } from '@/modules/orders/domain';
import { requireStaff } from '@/modules/panel/auth';
import { logTime } from '@/modules/workshop/actions';
import { canWriteWorkshop, madridToday, PHASE_LABEL, titleWithQty, workCode } from '@/modules/workshop/domain';
import { MAX_ENTRY_MINUTES } from '@/modules/workshop/forms';
import { getWorkshop, workshopNow } from '@/modules/workshop/source';

export const metadata = { title: 'Fichar horas' };

/** Fichar rápido desde el móvil: elegir la orden y empezar; luego, terminar. Las horas van a la persona que ha entrado. */
export default async function Fichar({ searchParams }: { searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const me = await requireStaff('taller');
  const { aviso, error } = await searchParams;
  const now = workshopNow();
  const w = await getWorkshop();
  const write = canWriteWorkshop(me.role);
  const t = w.my_timer;
  const orders = w.orders.filter((o) => o.phase !== 'hecho');
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/taller">Taller</Link><span aria-hidden="true">/</span><span>Fichar</span></nav>
      <header className="pn-head">
        <div>
          <h1>Fichar horas</h1>
          <p>{t ? 'Tienes un fichaje en marcha.' : '¿En qué te pones? Elige la orden y empieza.'} Las horas van a tu nombre, {me.name}.</p>
        </div>
      </header>
      <Flash aviso={aviso} error={error} />

      {t && (
        <section className="pn-card pn-wk-timer" id="fichaje" aria-labelledby="en-marcha">
          <h2 id="en-marcha">En marcha</h2>
          <p className="pn-flat"><Link href={`/panel/taller/orden/${t.work_order_id}`}>{workCode(t.number)} · {t.title}</Link></p>
          <p className="pn-dim pn-small">Desde el {shortStamp(t.started_at)}.</p>
          {write && (
            <form action={logTime} className="pn-col-form pn-gap">
              <input type="hidden" name="id" value={t.work_order_id} /><input type="hidden" name="volver" value="fichar" /><input type="hidden" name="accion" value="terminar" />
              <label className="pn-field"><span className="pn-m">Nota (opcional)</span><input className="pn-in" name="nota" maxLength={500} placeholder="Qué has hecho" /></label>
              <label className="pn-field"><span className="pn-m">Minutos, si se te olvidó parar</span><input className="pn-in pn-mono" name="minutos" type="number" min={1} max={MAX_ENTRY_MINUTES} /></label>
              <button className="pn-btn is-main pn-wk-big" type="submit">Terminar</button>
            </form>
          )}
        </section>
      )}

      <section className="pn-card" aria-labelledby="ordenes">
        <h2 id="ordenes">{t ? 'Lo siguiente' : 'Órdenes abiertas'}</h2>
        {orders.length ? (
          <ul className="pn-rows">
            {orders.map((o) => (
              <li className="pn-row pn-wk-pick" key={o.id}>
                <span className="pn-stack-tight">
                  <Link href={`/panel/taller/orden/${o.id}`}>{titleWithQty(o)}</Link>
                  <span className="pn-dim pn-xsmall">{workCode(o.number)} · {PHASE_LABEL[o.phase]}</span>
                  <span><UrgencyChip o={o} now={now} /></span>
                </span>
                {write && !t && (
                  <form action={logTime} className="pn-end">
                    <input type="hidden" name="id" value={o.id} /><input type="hidden" name="volver" value="fichar" /><input type="hidden" name="accion" value="empezar" />
                    <button className="pn-btn is-main" type="submit">Empezar<span className="pn-sr">: {o.title}</span></button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="pn-empty"><span className="pn-pin">Nada</span><span className="pn-dim">Nada que fichar. Sin dramas, o con los justos.</span></div>
        )}
      </section>

      {write && orders.length > 0 && (
        <section className="pn-card" aria-labelledby="a-mano">
          <h2 id="a-mano">Apuntar a mano</h2>
          <p className="pn-dim pn-small">Para lo que se hizo sin fichar. Un día anterior cuenta desde las 9:00.</p>
          <form action={logTime} className="pn-form pn-gap-top">
            <input type="hidden" name="volver" value="fichar" /><input type="hidden" name="accion" value="apuntar" />
            <label className="pn-field is-wide"><span className="pn-m">Orden</span>
              <select className="pn-in" name="id" required defaultValue="">
                <option value="" disabled>Elige la orden</option>
                {orders.map((o) => <option key={o.id} value={o.id}>{workCode(o.number)} · {titleWithQty(o)}</option>)}
              </select>
            </label>
            <label className="pn-field"><span className="pn-m">Minutos</span><input className="pn-in pn-mono" name="minutos" type="number" min={1} max={MAX_ENTRY_MINUTES} required placeholder="90" /></label>
            <label className="pn-field"><span className="pn-m">Día</span><input className="pn-in" name="dia" type="date" max={madridToday(now)} defaultValue={madridToday(now)} /></label>
            <label className="pn-field is-wide"><span className="pn-m">Nota (opcional)</span><input className="pn-in" name="nota" maxLength={500} /></label>
            <div className="is-wide"><button className="pn-btn" type="submit">Apuntar</button></div>
          </form>
        </section>
      )}
    </>
  );
}
