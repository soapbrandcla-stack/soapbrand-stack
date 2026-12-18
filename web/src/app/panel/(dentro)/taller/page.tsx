import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { WorkCard } from '@/components/panel/WorkParts';
import { shortStamp } from '@/modules/orders/domain';
import { canSee, requireStaff } from '@/modules/panel/auth';
import { saveMaterial } from '@/modules/workshop/actions';
import {
  BOARD, canWriteWorkshop, hrs, loadBars, materialChip, PHASE_LABEL, qty, SUPPLIER_TODO, UNIT_LABEL, UNITS, weekTitle, workCode,
} from '@/modules/workshop/domain';
import { getMaterials, getWorkshop, workshopNow } from '@/modules/workshop/source';

export const metadata = { title: 'Taller' };

export default async function Taller({ searchParams }: { searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const me = await requireStaff('taller');
  const { aviso, error } = await searchParams;
  const now = workshopNow();
  const [w, { materials }] = await Promise.all([getWorkshop(), getMaterials()]);
  const write = canWriteWorkshop(me.role);
  const can = { pedidos: canSee(me.role, 'pedidos'), customs: canSee(me.role, 'customs'), market: canSee(me.role, 'market') };
  const bars = loadBars(w.days, w.capacity_minutes);
  const planned = bars.reduce((a, b) => a + b.planned, 0);
  const toOrder = materials.filter((m) => materialChip(m).label === 'Pedir').length;
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Control · producción</span>
          <h1>Taller</h1>
          <p>Lo que se cose, se estampa y se empaqueta esta semana. Sin dramas, o con los justos.</p>
        </div>
        {write && (
          <div className="pn-actions">
            <Link className="pn-btn" href="/panel/taller/fichar">Fichar horas</Link>
            <Link className="pn-btn is-main" href="/panel/taller/orden/nueva">+ Orden de trabajo</Link>
          </div>
        )}
      </header>
      <Flash aviso={aviso} error={error} />
      {w.my_timer && (
        <p className="pn-note is-warn" role="status">
          Estás fichando en <Link href={`/panel/taller/orden/${w.my_timer.work_order_id}#fichaje`}>{workCode(w.my_timer.number)} · {w.my_timer.title}</Link> desde
          el {shortStamp(w.my_timer.started_at)}. <Link href="/panel/taller/fichar">Terminar</Link>
        </p>
      )}

      <section className="pn-card pn-wk-week" aria-labelledby="carga">
        <div className="pn-card-head">
          <h2 id="carga">Carga de la semana · {weekTitle(w.week_start)}</h2>
          <span className="pn-mono">{hrs(planned)} de {hrs(w.capacity_minutes)}</span>
        </div>
        <div className="pn-wk-load" role="img" aria-label={`Carga diaria: ${bars.map((b) => b.aria).join(', ')}.`}>
          {bars.map((b) => (
            <div className={'pn-wk-day' + (b.over ? ' is-over' : '')} key={b.date}>
              <div className="pn-meter"><span style={{ width: `${b.pct}%` }} /></div>
              <span className="pn-m">{b.label}</span>
            </div>
          ))}
        </div>
        <p className="pn-dim pn-xsmall pn-flat">Horas previstas de lo que vence cada día sin estar hecho. ▲ con 8 h o más.</p>
      </section>

      {w.orders.length ? (
        <div className="pn-wk-board">
          {BOARD.map((p) => {
            const list = w.orders.filter((o) => o.phase === p);
            return (
              <section className="pn-col" key={p} aria-labelledby={`fase-${p}`}>
                <header><h2 className="pn-m" id={`fase-${p}`}>{PHASE_LABEL[p]}</h2><span className="pn-m">{list.length}</span></header>
                {list.length
                  ? list.map((o) => <WorkCard key={o.id} o={o} now={now} can={can} write={write} />)
                  : <p className="pn-dim pn-small pn-wk-none">Nada aquí.</p>}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="pn-card pn-empty is-center">
          <span className="pn-pin">Nada</span>
          <span className="pn-dim">Ni una puntada pendiente. Sin dramas, o con los justos.</span>
          {write && <Link className="pn-btn is-main" href="/panel/taller/orden/nueva">+ Orden de trabajo</Link>}
        </div>
      )}

      <section className="pn-card pn-flush" id="materiales" aria-labelledby="materiales-titulo">
        <div className="pn-card-head pn-pad">
          <h2 id="materiales-titulo">Materiales</h2>
          <Link className="pn-btn is-small" href="/panel/taller/pedir">Pedir lo marcado{toOrder ? ` (${toOrder})` : ''}</Link>
        </div>
        {materials.length ? (
          <div className="pn-scroll">
            <table className="pn-t is-pieces pn-wk-materials">
              <thead><tr><th scope="col">Material</th><th scope="col" className="pn-num">Quedan</th><th scope="col" className="pn-num">Mínimo</th><th scope="col">Proveedor</th><th scope="col">Estado</th></tr></thead>
              <tbody>
                {materials.map((m) => {
                  const chip = materialChip(m);
                  return (
                    <tr key={m.id}>
                      <th scope="row"><Link href={`/panel/taller/material/${m.id}`}>{m.name}</Link></th>
                      <td className="pn-mono pn-num" data-label="Quedan">{qty(m.stock, m.unit)}</td>
                      <td className="pn-mono pn-num pn-dim" data-label="Mínimo">{qty(m.min_stock, m.unit)}</td>
                      <td className="pn-dim" data-label="Proveedor">{m.supplier || SUPPLIER_TODO}</td>
                      <td data-label="Estado"><span className={`pn-chip ${chip.cls}`}>{chip.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pn-empty pn-pad"><span className="pn-dim">Sin materiales apuntados. Ni un hilo: cuesta creerlo.</span></div>
        )}
        {write && (
          <details className="pn-pad pn-wk-add">
            <summary className="pn-btn is-small">Añadir material</summary>
            <form action={saveMaterial} className="pn-form pn-gap-top">
              <input type="hidden" name="volver" value="taller" />
              <label className="pn-field is-wide"><span className="pn-m">Nombre</span><input className="pn-in" name="nombre" required maxLength={120} placeholder="Algodón orgánico 300 g · negro" /></label>
              <label className="pn-field"><span className="pn-m">Unidad</span>
                <select className="pn-in" name="unidad" defaultValue="m">{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
              </label>
              <label className="pn-field"><span className="pn-m">Quedan</span><input className="pn-in pn-mono" name="stock" inputMode="decimal" placeholder="0" /></label>
              <label className="pn-field"><span className="pn-m">Mínimo</span><input className="pn-in pn-mono" name="minimo" inputMode="decimal" placeholder="0" /></label>
              <label className="pn-field"><span className="pn-m">Proveedor</span><input className="pn-in" name="proveedor" maxLength={120} placeholder={SUPPLIER_TODO} /></label>
              <div className="is-wide"><button className="pn-btn is-main" type="submit">Añadir material</button></div>
            </form>
          </details>
        )}
      </section>
    </>
  );
}
