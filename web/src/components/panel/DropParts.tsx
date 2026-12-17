/* Piezas de Colecciones y drops (06): línea de fases, KPIs, ficha con fechas y vista previa del aviso. */
import { euros, pct } from '@/modules/crm/domain';
import { saveDrop } from '@/modules/drops/actions';
import { dayHour, dropKpis, isoToMadridLocal, phaseSteps, type DropFacts } from '@/modules/drops/domain';

const personas = (n: number) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'persona' : 'personas'}`;

export function DropTimeline({ drop }: { drop: Parameters<typeof phaseSteps>[0] }) {
  return (
    <ol className="pn-steps pn-phases" aria-label="Fases del drop">
      {phaseSteps(drop).map((s) => (
        <li key={s.phase} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}>
          <span className="pn-m">{s.state === 'done' ? '✓ ' : s.state === 'now' ? '● ' : ''}{s.label}
            {s.state === 'now' && <span className="pn-sr"> (fase actual)</span>}{s.state === 'skip' && <span className="pn-sr"> (no aplica)</span>}</span>
          <span className="pn-dim pn-xsmall">{s.when}</span>
        </li>
      ))}
    </ol>
  );
}

/** KPIs del drop: antes de abrir, lo que hay y la expectación; abierto o después, lo vendido. */
export function DropKpis({ drop }: { drop: DropFacts }) {
  const k = dropKpis(drop);
  const sold = drop.phase === 'abierto' || drop.phase === 'agotado' || drop.phase === 'archivo';
  return (
    <dl className="pn-drop-kpis">
      <div><dt className="pn-m">Piezas</dt><dd>{drop.pieces} · {sold ? k.unitsTotal : drop.units_available} uds.</dd></div>
      {sold ? (
        <>
          <div><dt className="pn-m">Vendido</dt><dd>{drop.units_sold} de {k.unitsTotal} uds.{k.soldBp != null && ` · ${pct(k.soldBp)}`}</dd></div>
          <div><dt className="pn-m">Ingresos</dt><dd>{euros(drop.revenue_cents)}</dd></div>
        </>
      ) : (
        <>
          <div><dt className="pn-m">Lista de espera</dt><dd>{personas(drop.waitlist_consent)}</dd></div>
          <div><dt className="pn-m">Llaves</dt><dd>{drop.keys_total ? `${drop.keys_used} de ${drop.keys_total} usadas` : 'Sin llaves'}</dd></div>
        </>
      )}
      <div><dt className="pn-m">Si se vende todo</dt><dd>{euros(drop.potential_cents)}</dd></div>
    </dl>
  );
}

/** Barra «vendido» de un drop abierto (canvas: «41 de 64 uds. · 64 %»). */
export function SoldMeter({ drop }: { drop: DropFacts }) {
  const k = dropKpis(drop);
  return (
    <>
      <div className="pn-money"><span className="pn-dim">Vendido</span><span className="pn-mono">{drop.units_sold} de {k.unitsTotal} uds.{k.soldBp != null && ` · ${pct(k.soldBp)}`}</span></div>
      <div className="pn-meter" role="img" aria-label={`${k.soldBp == null ? 0 : Math.round(k.soldBp / 100)} % vendido`}>
        <span style={{ width: `${k.soldBp == null ? 0 : k.soldBp / 100}%` }} />
      </div>
      <div className="pn-money"><span className="pn-dim">Ingresos</span><span className="pn-mono">{euros(drop.revenue_cents)}</span></div>
      {drop.opens_at && <div className="pn-money"><span className="pn-dim">Abrió</span><span>{dayHour(drop.opens_at)}</span></div>}
    </>
  );
}

type DropFormValues = Partial<Pick<DropFacts, 'id' | 'slug' | 'number' | 'name' | 'copy' | 'draft' | 'announce_at' | 'key_opens_at' | 'opens_at' | 'archived_at'>>;

/** Ficha y fechas (alta y edición). Las fechas van en hora de Madrid; la base vuelve a comprobar el orden. */
export function DropForm({ drop, canWrite, slugLocked }: { drop: DropFormValues | null; canWrite: boolean; slugLocked: boolean }) {
  const d = drop ?? {};
  return (
    <form action={saveDrop} className="pn-form">
      {d.id && <input type="hidden" name="id" value={d.id} />}
      <input type="hidden" name="volver" value={d.slug ?? 'nueva'} />
      <label className="pn-field"><span className="pn-m">Nombre</span>
        <input className="pn-in" name="nombre" required maxLength={80} defaultValue={d.name ?? ''} placeholder="Nombre de la colección" /></label>
      <label className="pn-field"><span className="pn-m">Número</span>
        <input className="pn-in pn-mono" name="numero" required inputMode="numeric" pattern="[0-9]{2,3}" maxLength={3} defaultValue={d.number ?? ''} placeholder="02" /></label>
      <label className="pn-field"><span className="pn-m">URL (/drops/…)</span>
        <input className="pn-in pn-mono" name="slug" maxLength={60} defaultValue={d.slug ?? ''} placeholder="sale del nombre" readOnly={slugLocked}
          aria-describedby={slugLocked ? 'slug-fija' : undefined} /></label>
      {slugLocked && <p id="slug-fija" className="pn-dim pn-small is-wide">La URL no cambia: el drop ya se ve en la web (enlaces, redes, pedidos).</p>}
      <label className="pn-field is-wide"><span className="pn-m">Texto</span>
        <textarea className="pn-in" name="texto" maxLength={600} defaultValue={d.copy ?? ''} rows={3} /></label>
      <fieldset className="pn-fieldset is-wide">
        <legend className="pn-m">Fechas (hora de Madrid). Anuncio ≤ llave &lt; apertura &lt; archivo; vacías, sin fecha.</legend>
        <div className="pn-form">
          <label className="pn-field"><span>Anuncio</span><input className="pn-in" type="datetime-local" name="anuncio" defaultValue={isoToMadridLocal(d.announce_at ?? null)} /></label>
          <label className="pn-field"><span>Con llave</span><input className="pn-in" type="datetime-local" name="llave" defaultValue={isoToMadridLocal(d.key_opens_at ?? null)} /></label>
          <label className="pn-field"><span>Abierto</span><input className="pn-in" type="datetime-local" name="apertura" defaultValue={isoToMadridLocal(d.opens_at ?? null)} /></label>
          <label className="pn-field"><span>Archivo</span><input className="pn-in" type="datetime-local" name="archivo" defaultValue={isoToMadridLocal(d.archived_at ?? null)} /></label>
        </div>
      </fieldset>
      <label className="pn-check is-wide"><span>Borrador: no sale en la web aunque llegue la fecha</span>
        <input type="checkbox" name="borrador" value="1" defaultChecked={d.draft ?? true} /></label>
      <p className="pn-dim pn-small is-wide">«Agotado» llega solo cuando no queda stock. Las fases cambian solas en cada fecha.</p>
      {canWrite && <div className="pn-field is-wide"><button className="pn-btn is-main" type="submit">{d.id ? 'Guardar ficha y fechas' : 'Crear colección'}</button></div>}
    </form>
  );
}

/** Vista previa del aviso con la identidad Expediente. Texto fijo de ejemplo: el envío real no está activo. */
export function NoticePreview({ drop, subject }: { drop: Pick<DropFacts, 'name' | 'number' | 'slug' | 'opens_at' | 'key_opens_at'>; subject: string }) {
  return (
    <figure className="pn-mail" aria-label="Vista previa del correo">
      <figcaption className="pn-m">Vista previa · no se envía</figcaption>
      <div className="pn-mail-head"><span className="pn-mono">SOAPBRXND</span><span className="pn-dim pn-xsmall">Para: quien se apuntó a la lista de espera</span></div>
      <p className="pn-mail-subject">{subject || 'Sin asunto'}</p>
      <p className="pn-m">Drop {drop.number}</p>
      <p className="pn-pin pn-mail-name">{drop.name}</p>
      <p>{drop.opens_at ? `Abre el ${dayHour(drop.opens_at)} (hora de Madrid).` : 'Fecha de apertura por confirmar.'}
        {drop.key_opens_at && ` Con llave, desde el ${dayHour(drop.key_opens_at)}.`}</p>
      <p>Lo que haya, estará en la web. Cuando se acabe, se acabó: no repetimos.</p>
      <p><span className="pn-mail-cta">Ver el drop</span> <span className="pn-dim pn-xsmall">/drops/{drop.slug}</span></p>
      <p className="pn-dim pn-xsmall">Te escribimos porque pediste (y confirmaste) que te avisáramos de este drop. <span className="pn-mail-link">Darme de baja de este aviso</span> <span className="pn-dim">(enlace personal de un clic en cada correo)</span></p>
    </figure>
  );
}
