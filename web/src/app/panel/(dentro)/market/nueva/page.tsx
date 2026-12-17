import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { CostCard, FichaCard } from '@/components/panel/PieceForm';
import { getPiece } from '@/modules/market/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Nueva pieza' };

type Search = { aviso?: string; error?: string };

export default async function NuevaPieza({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff('market');
  const sp = await searchParams;
  const form = (await getPiece(null))!;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/market">Market</Link><span aria-hidden="true">/</span><span>Nueva pieza</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">Pieza · borrador</span>
          <h1>Nueva pieza</h1>
          <p>Primero la ficha. Las fotos y las tallas, al guardar el borrador.</p>
        </div>
        <div className="pn-actions">
          <button className="pn-btn is-main" type="submit" form="pieza" name="intencion" value="borrador">Guardar borrador</button>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <div className="pn-split">
        <div><FichaCard piece={null} options={form} /></div>
        <aside>
          <CostCard piece={null} rateCents={form.rate_cents} />
          <section className="pn-card pn-stack" aria-labelledby="visibilidad">
            <h2 id="visibilidad" className="pn-flat">Visibilidad</h2>
            <p className="pn-small pn-flat">Borrador: no sale en la web hasta que la publiques con al menos una talla con stock.</p>
            <label className="pn-check"><span>Mostrar «quedan X»</span><input form="pieza" type="checkbox" name="quedan" value="1" defaultChecked /></label>
          </section>
          <div className="pn-card pn-stack">
            <div className="pn-actions"><button className="pn-btn is-main" type="submit" form="pieza" name="intencion" value="borrador">Guardar borrador</button></div>
          </div>
        </aside>
      </div>
    </>
  );
}
