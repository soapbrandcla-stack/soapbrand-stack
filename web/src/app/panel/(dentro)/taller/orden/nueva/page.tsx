import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { WorkOrderFields } from '@/components/panel/WorkParts';
import { customCode } from '@/modules/crm/domain';
import { requireStaff } from '@/modules/panel/auth';
import { saveWorkOrder } from '@/modules/workshop/actions';
import { getWorkshopOptions } from '@/modules/workshop/source';

export const metadata = { title: 'Nueva orden de trabajo' };

/*
 * Al pagar un pedido no se abre ninguna orden sola: la abre el taller aquí (o
 * desde la ficha del pedido, «Pasar a taller», que llega con ?origen=pedido:<id>).
 */
export default async function NuevaOrden({ searchParams }: { searchParams: Promise<{ origen?: string; error?: string; aviso?: string }> }) {
  await requireStaff('taller');
  const sp = await searchParams;
  const opt = await getWorkshopOptions();
  const values = [
    ...opt.orders.map((o) => `pedido:${o.id}`),
    ...opt.customs.flatMap((c) => [`custom:${c.id}`, ...c.items.map((i) => `custom:${c.id}:${i.id}`)]),
    ...opt.products.flatMap((p) => [`reposicion:${p.id}`, ...p.variants.map((v) => `reposicion:${p.id}:${v.id}`)]),
  ];
  const chosen = sp.origen && values.includes(sp.origen) ? sp.origen : '';
  const nothing = !values.length;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/taller">Taller</Link><span aria-hidden="true">/</span><span>Nueva orden</span></nav>
      <header className="pn-head">
        <div>
          <h1>Nueva orden de trabajo</h1>
          <p>De un pedido pagado, de un custom en marcha o para reponer una pieza del Market. Entra en «En cola».</p>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <section className="pn-card" aria-labelledby="datos">
        <h2 id="datos">Datos de la orden</h2>
        {nothing ? (
          <div className="pn-empty"><span className="pn-dim">No hay pedidos por preparar, customs en marcha ni piezas en el Market. Sin dramas: hoy no se cose.</span></div>
        ) : (
          <form action={saveWorkOrder} className="pn-form">
            <label className="pn-field is-wide"><span className="pn-m">De dónde sale</span>
              <select className="pn-in" name="origen" required defaultValue={chosen}>
                <option value="" disabled>Elige un pedido, un custom o una pieza</option>
                {opt.orders.length > 0 && (
                  <optgroup label="Pedidos por preparar">
                    {opt.orders.map((o) => <option key={o.id} value={`pedido:${o.id}`}>Pedido #{o.number}{o.label ? ` · ${o.label}` : ''}</option>)}
                  </optgroup>
                )}
                {opt.customs.map((c) => (
                  <optgroup key={c.id} label={`Custom ${customCode(c.number)}`}>
                    <option value={`custom:${c.id}`}>{customCode(c.number)} · todo el encargo</option>
                    {c.items.map((i) => <option key={i.id} value={`custom:${c.id}:${i.id}`}>{customCode(c.number)} · {i.name}</option>)}
                  </optgroup>
                ))}
                {opt.products.length > 0 && (
                  <optgroup label="Reponer del Market">
                    {opt.products.flatMap((p) => [
                      <option key={p.id} value={`reposicion:${p.id}`}>{p.name}</option>,
                      ...p.variants.filter((v) => v.label).map((v) => <option key={v.id} value={`reposicion:${p.id}:${v.id}`}>{p.name} · {v.label}</option>),
                    ])}
                  </optgroup>
                )}
              </select>
            </label>
            <WorkOrderFields staff={opt.staff} creating />
            <p className="pn-dim pn-small is-wide">En un custom, las horas que se fichen en la orden cuentan como horas reales de su pieza y en la rentabilidad del encargo.</p>
            <div className="is-wide pn-actions">
              <button className="pn-btn is-main" type="submit">Abrir la orden</button>
              <Link className="pn-btn" href="/panel/taller">Cancelar</Link>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
