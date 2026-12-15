import Link from 'next/link';
import { Carpetas, CustomsCta, Franja, Lavadora } from '@/components/expediente/Blocks';
import { PieceCard } from '@/components/expediente/PieceCard';
import { ESLOGAN, PARTE_DE_HORAS } from '@/data/expediente';
import { archiveItems, marketItems } from '@/modules/catalog/market';
import { getCatalog } from '@/modules/catalog/source';

export const dynamic = 'force-dynamic';

/* Portada Expediente. La lavandería pixel vive en /lavanderia. */
export default async function Home() {
  const view = await getCatalog();
  const market = marketItems(view).slice(0, 6);
  const sold = archiveItems(view).filter((m) => m.left === 0).slice(0, Math.max(0, 6 - market.length) || 1);
  const next = view.visibleDrops().find((d) => ['llave', 'anunciado'].includes(view.phaseOf(d))) ?? null;
  const total = PARTE_DE_HORAS.reduce((s, r) => s + r.horas, 0);
  return (
    <>
      <section className="x-hero" aria-label="Portada">
        <div className="x-hero-main">
          <p className="x-mono">ASUNTO:</p>
          <div className="x-neon" role="img" aria-label={ESLOGAN}><i /></div>
          <h1>Ropa hecha a mano por alguien que odia hacer ropa.</h1>
          <p className="x-lede">Piezas únicas o de pocas unidades. Sin reposición, sin ganas. Cuando se acaban, se archivan.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Link className="x-cta" href="/market">Ver lo que queda</Link>
            <Link className="x-ghost" href="/customs">Pedir un custom</Link>
          </div>
        </div>
        <aside className="x-hours" aria-labelledby="horas">
          <div className="x-hours-head x-mono"><span id="horas">PARTE DE HORAS · ESTA SEMANA</span><Link href="/biografia" className="x-red">BIO →</Link></div>
          <table className="x-ts">
            <thead><tr><th scope="col" style={{ width: '24%' }}>Día</th><th scope="col" style={{ width: '58%' }}>Tarea</th><th scope="col" className="x-num" style={{ width: '18%' }}>Horas</th></tr></thead>
            <tbody>{PARTE_DE_HORAS.map((r) => <tr key={r.dia}><th scope="row">{r.dia}</th><td>{r.tarea}</td><td className="x-num">{r.horas}</td></tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td>Ninguna pagada</td><td className="x-num">{total}</td></tr></tfoot>
          </table>
        </aside>
      </section>

      <Franja />

      <section className="x-sec" aria-labelledby="market">
        <div className="x-head">
          <h2 id="market">05 Market <span className="x-mono">· partes de incidencia abiertos</span></h2>
          <Link className="x-mono" href="/market">VER TODO →</Link>
        </div>
        {market.length === 0 && sold.length === 0
          ? <p className="x-empty">No queda nada. Por fin. Vuelve con el próximo drop.</p>
          : <div className="x-grid">{[...market, ...sold].map((m, i) => <PieceCard key={m.product.id} item={m} view={view} index={i} />)}</div>}
      </section>

      <section className="x-sec" aria-labelledby="colecciones">
        <div className="x-head">
          <h2 id="colecciones">01 Colecciones <span className="x-mono">· carpetas archivadas</span></h2>
          <Link className="x-mono" href="/colecciones">VER TODAS →</Link>
        </div>
        <Carpetas />
      </section>

      <Lavadora drop={next} />
      <CustomsCta />
    </>
  );
}
