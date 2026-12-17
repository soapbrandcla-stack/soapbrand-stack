/*
 * «Ajustar stock» sin JavaScript: talla, sumar/restar o dejar en un valor, y el
 * motivo (obligatorio; queda en el registro). Nunca baja de las reservas vivas.
 */
import { adjustStock } from '@/modules/market/actions';
import { availableOf, type PieceFacts } from '@/modules/market/domain';

export function StockAdjust({ pieces, back, id = 'ajustar', title = 'Ajustar stock' }: { pieces: PieceFacts[]; back: string; id?: string; title?: string }) {
  const withSizes = pieces.filter((p) => p.variants.length);
  return (
    <section className="pn-card" id={id} aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`}>{title}</h2>
      {withSizes.length ? (
        <form action={adjustStock} className="pn-col-form pn-gap">
          <input type="hidden" name="volver" value={back} />
          <label className="pn-field"><span className="pn-m">Talla</span>
            <select className="pn-in" name="talla" required>
              {withSizes.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.variants.map((v) => (
                    <option key={v.id} value={v.id}>{p.name} · {v.label || 'Única'} · stock {v.stock}{v.held ? ` (${v.held} reservada${v.held === 1 ? '' : 's'})` : ''} · disponible {availableOf(v)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <fieldset className="pn-fieldset">
            <legend className="pn-m">Cómo</legend>
            <div className="pn-radios">
              <label><input type="radio" name="modo" value="delta" defaultChecked /> Sumar o restar (+3, −2)</label>
              <label><input type="radio" name="modo" value="set" /> Dejar en</label>
            </div>
          </fieldset>
          <div className="pn-inline">
            <label className="pn-field pn-narrow"><span className="pn-m">Cantidad</span>
              <input className="pn-in pn-mono" name="cantidad" inputMode="text" required placeholder="+3" />
            </label>
            <label className="pn-field pn-grow2"><span className="pn-m">Motivo</span>
              <input className="pn-in" name="motivo" minLength={3} maxLength={200} required placeholder="Recuento, llegan del taller, una con tara…" />
            </label>
          </div>
          <p className="pn-dim pn-small">No baja de las unidades que alguien está pagando ahora. A 0, la pieza sale del Market y pasa al Archivo.</p>
          <div><button className="pn-btn is-main" type="submit">Ajustar stock</button></div>
        </form>
      ) : <p className="pn-dim pn-flat">Ninguna pieza tiene tallas todavía.</p>}
    </section>
  );
}
