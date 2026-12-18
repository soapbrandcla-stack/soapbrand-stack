/*
 * Piezas del Taller (pantalla 11), sin JavaScript: tarjeta de una orden de
 * trabajo y el botón «Pasar a…» (en móvil no hay arrastre: se pulsa).
 */
import Link from 'next/link';
import { shortDate } from '@/modules/crm/domain';
import { moveWorkOrder } from '@/modules/workshop/actions';
import {
  BOARD, canMoveWork, hoursText, nextPhase, originHref, originLabel, PHASE_LABEL, titleWithQty, urgency, URGENCY_CHIP, workCode, type Phase, type WorkOrder,
} from '@/modules/workshop/domain';

export type OriginAccess = { pedidos: boolean; customs: boolean; market: boolean };

export function Origin({ o, can }: { o: WorkOrder; can: OriginAccess }) {
  const label = originLabel(o) + (o.custom?.item_name && o.custom.item_name !== o.title ? ` · ${o.custom.item_name}` : '');
  const href = originHref(o, can);
  return href ? <Link href={href} className="pn-dim pn-xsmall">{label}</Link> : <span className="pn-dim pn-xsmall">{label}</span>;
}

/** Siguiente paso de una orden: la columna de al lado, o «Hecho» desde «Listo para enviar». */
export function MoveButton({ o, back, main = false }: { o: Pick<WorkOrder, 'id' | 'phase' | 'title'>; back: string; main?: boolean }) {
  const to = nextPhase(o.phase);
  if (!to || !canMoveWork(o.phase, to).ok) return null;
  return (
    <form action={moveWorkOrder}>
      <input type="hidden" name="id" value={o.id} /><input type="hidden" name="volver" value={back} /><input type="hidden" name="fase" value={to} />
      <button type="submit" className={'pn-btn is-small pn-wk-move' + (main ? ' is-main' : '')}>
        {to === 'hecho' ? 'Dar por hecha' : `Pasar a «${PHASE_LABEL[to]}»`}<span className="pn-sr">: {o.title}</span>
      </button>
    </form>
  );
}

/** Todas las fases a las que se puede pasar desde la actual (ficha de la orden). */
export function MoveAll({ o, back }: { o: Pick<WorkOrder, 'id' | 'phase' | 'title'>; back: string }) {
  const next = nextPhase(o.phase);
  const targets = ([...BOARD, 'hecho'] as Phase[]).filter((p) => p !== o.phase && canMoveWork(o.phase, p).ok);
  if (!targets.length) return <p className="pn-dim pn-small">Orden hecha: ya no cambia de fase.</p>;
  return (
    <div className="pn-actions">
      {targets.map((p) => (
        <form action={moveWorkOrder} key={p}>
          <input type="hidden" name="id" value={o.id} /><input type="hidden" name="volver" value={back} /><input type="hidden" name="fase" value={p} />
          <button type="submit" className={'pn-btn' + (p === next ? ' is-main' : '')}>{p === 'hecho' ? 'Dar por hecha' : `Pasar a «${PHASE_LABEL[p]}»`}</button>
        </form>
      ))}
    </div>
  );
}

export function UrgencyChip({ o, now }: { o: Pick<WorkOrder, 'phase' | 'due_date'>; now: Date }) {
  const u = urgency(o, now);
  return u ? <span className={`pn-chip ${URGENCY_CHIP[u].cls}`}>{URGENCY_CHIP[u].label}</span> : null;
}

export function WorkCard({ o, now, can, write }: { o: WorkOrder; now: Date; can: OriginAccess; write: boolean }) {
  return (
    <article className="pn-card pn-wk-card" aria-labelledby={`ot-${o.id}`}>
      {(urgency(o, now) || o.open_timer) && (
        <div className="pn-chips"><UrgencyChip o={o} now={now} />{o.open_timer && <span className="pn-chip">Fichando</span>}</div>
      )}
      <Link href={`/panel/taller/orden/${o.id}`} className="pn-wk-title" id={`ot-${o.id}`}>
        {titleWithQty(o)}<span className="pn-sr"> · {workCode(o.number)}</span>
      </Link>
      <Origin o={o} can={can} />
      <footer>
        <span className="pn-dim">{o.due_date ? `Para el ${shortDate(o.due_date)}` : 'Sin fecha'}</span>
        <span className="pn-mono">{hoursText(o)}</span>
      </footer>
      {write && <MoveButton o={o} back="taller" />}
    </article>
  );
}

/** Campos comunes de una orden (alta y edición). */
export function WorkOrderFields({ o, staff, creating }: {
  o?: Pick<WorkOrder, 'title' | 'quantity' | 'due_date' | 'planned_minutes' | 'assigned_to'> & { notes: string };
  staff: { id: string; name: string }[]; creating: boolean;
}) {
  return (
    <>
      <label className="pn-field is-wide"><span className="pn-m">Título{creating ? ' (opcional)' : ''}</span>
        <input className="pn-in" name="titulo" maxLength={160} required={!creating} defaultValue={o?.title ?? ''}
          placeholder={creating ? 'Vacío = el nombre de la pieza o del pedido' : undefined} />
      </label>
      <label className="pn-field"><span className="pn-m">Cantidad</span>
        <input className="pn-in pn-mono" name="cantidad" type="number" min={1} max={999} required defaultValue={o?.quantity ?? 1} />
      </label>
      <label className="pn-field"><span className="pn-m">Para el</span>
        <input className="pn-in" name="fecha" type="date" defaultValue={o?.due_date ?? ''} />
      </label>
      <label className="pn-field"><span className="pn-m">Horas previstas</span>
        <input className="pn-in pn-mono" name="horas" inputMode="decimal" placeholder="2,5" defaultValue={o?.planned_minutes ? String(Math.round((o.planned_minutes / 60) * 100) / 100).replace('.', ',') : ''} />
      </label>
      <label className="pn-field"><span className="pn-m">A quién va</span>
        <select className="pn-in" name="asignada" defaultValue={o?.assigned_to ?? ''}>
          <option value="">Sin asignar</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="pn-field is-wide"><span className="pn-m">Notas</span>
        <textarea className="pn-in" name="notas" maxLength={4000} rows={3} defaultValue={o?.notes ?? ''} placeholder="Tela, colores, tallas, lo que haya que recordar." />
      </label>
    </>
  );
}
