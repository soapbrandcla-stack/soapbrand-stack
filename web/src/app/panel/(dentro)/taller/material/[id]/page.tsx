import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash } from '@/components/panel/Flash';
import { shortStamp } from '@/modules/orders/domain';
import { requireStaff } from '@/modules/panel/auth';
import { adjustMaterial, saveMaterial } from '@/modules/workshop/actions';
import { canWriteWorkshop, materialChip, qty, SUPPLIER_TODO, UNIT_LABEL, UNITS } from '@/modules/workshop/domain';
import { getMaterial } from '@/modules/workshop/source';

export const metadata = { title: 'Material' };

const num = (n: number) => String(n).replace('.', ',');

export default async function Material({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const me = await requireStaff('taller');
  const { id } = await params;
  const { aviso, error } = await searchParams;
  const r = await getMaterial(id);
  if (!r) notFound();
  const { material: m, movements } = r;
  const write = canWriteWorkshop(me.role);
  const chip = materialChip(m);
  const hidden = <><input type="hidden" name="id" value={m.id} /><input type="hidden" name="volver" value={`material:${m.id}`} /></>;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/taller#materiales">Taller · materiales</Link><span aria-hidden="true">/</span><span>{m.name}</span></nav>
      <header className="pn-head">
        <div>
          <div className="pn-title-row"><h1>{m.name}</h1><span className={`pn-chip ${chip.cls}`}>{chip.label}</span>{!m.active && <span className="pn-chip">Fuera de la lista</span>}</div>
          <span className="pn-dim">Quedan <span className="pn-mono">{qty(m.stock, m.unit)}</span> · mínimo <span className="pn-mono">{qty(m.min_stock, m.unit)}</span> · {m.supplier || SUPPLIER_TODO}</span>
        </div>
      </header>
      <Flash aviso={aviso} error={error} />
      <div className="pn-split">
        <div>
          {write && (
            <section className="pn-card" id="ajustar" aria-labelledby="ajustar-titulo">
              <h2 id="ajustar-titulo">Ajustar stock</h2>
              <form action={adjustMaterial} className="pn-col-form pn-gap">
                {hidden}
                <fieldset className="pn-fieldset">
                  <legend className="pn-m">Cómo</legend>
                  <div className="pn-radios">
                    <label><input type="radio" name="modo" value="sumar" defaultChecked /> Sumar (llega material)</label>
                    <label><input type="radio" name="modo" value="restar" /> Restar (se gasta)</label>
                    <label><input type="radio" name="modo" value="fijar" /> Dejar en (recuento)</label>
                  </div>
                </fieldset>
                <div className="pn-inline">
                  <label className="pn-field pn-narrow"><span className="pn-m">Cantidad ({m.unit === 'ud' ? 'unidades' : m.unit})</span><input className="pn-in pn-mono" name="cantidad" inputMode="decimal" required placeholder="2,5" /></label>
                  <label className="pn-field pn-grow2"><span className="pn-m">Motivo</span><input className="pn-in" name="motivo" minLength={3} maxLength={200} required placeholder="Llegó el pedido, recuento, gastado en OT-004…" /></label>
                </div>
                <p className="pn-dim pn-small">Nunca baja de 0. Queda apuntado con su motivo.</p>
                <div><button className="pn-btn is-main" type="submit">Ajustar stock</button></div>
              </form>
            </section>
          )}
          <section className="pn-card" aria-labelledby="movimientos">
            <h2 id="movimientos">Movimientos</h2>
            {movements.length ? (
              <div className="pn-scroll">
                <table className="pn-t is-narrow">
                  <thead><tr><th scope="col">Cuándo</th><th scope="col" className="pn-num">Cambio</th><th scope="col" className="pn-num">Queda</th><th scope="col">Motivo</th></tr></thead>
                  <tbody>
                    {movements.map((x) => (
                      <tr key={x.id}>
                        <th scope="row" className="pn-mono pn-nowrap">{shortStamp(x.at)}</th>
                        <td className="pn-mono pn-num">{x.delta > 0 ? '+' : '−'}{qty(Math.abs(x.delta), m.unit)}</td>
                        <td className="pn-mono pn-num">{qty(x.stock_after, m.unit)}</td>
                        <td className="pn-dim">{x.reason}{x.author ? ` · ${x.author}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pn-dim pn-small pn-flat">Sin movimientos apuntados.</p>}
          </section>
        </div>
        <aside>
          {write && (
            <section className="pn-card" id="ficha" aria-labelledby="ficha-titulo">
              <h2 id="ficha-titulo">Ficha</h2>
              <form action={saveMaterial} className="pn-col-form pn-gap">
                {hidden}
                <label className="pn-field"><span className="pn-m">Nombre</span><input className="pn-in" name="nombre" required maxLength={120} defaultValue={m.name} /></label>
                <label className="pn-field"><span className="pn-m">Unidad</span>
                  <select className="pn-in" name="unidad" defaultValue={m.unit}>{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
                </label>
                <label className="pn-field"><span className="pn-m">Mínimo</span><input className="pn-in pn-mono" name="minimo" inputMode="decimal" defaultValue={num(m.min_stock)} /></label>
                <label className="pn-field"><span className="pn-m">Proveedor</span><input className="pn-in" name="proveedor" maxLength={120} defaultValue={m.supplier ?? ''} placeholder={SUPPLIER_TODO} /></label>
                <fieldset className="pn-fieldset">
                  <legend className="pn-m">En la lista</legend>
                  <div className="pn-radios">
                    <label><input type="radio" name="activo" value="1" defaultChecked={m.active} /> Sí</label>
                    <label><input type="radio" name="activo" value="0" defaultChecked={!m.active} /> Ya no se usa</label>
                  </div>
                </fieldset>
                <div><button className="pn-btn" type="submit">Guardar ficha</button></div>
              </form>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
