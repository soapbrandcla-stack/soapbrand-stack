import { Franja } from '@/components/expediente/Blocks';
import { PieceCard } from '@/components/expediente/PieceCard';
import { marketItems } from '@/modules/catalog/market';
import { getCatalog } from '@/modules/catalog/source';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Market', description: 'Lo que queda: piezas únicas o de pocas unidades. Sin reposición.', alternates: { canonical: '/market' } };

export default async function Market() {
  const view = await getCatalog();
  const items = marketItems(view);
  return (
    <>
      <p className="x-mono">05 MARKET · PARTES DE INCIDENCIA ABIERTOS</p>
      <h1>Market</h1>
      <p className="x-lede">Lo que queda. Piezas únicas o de pocas unidades. Cuando llegan a cero pasan al archivo y yo descanso.</p>
      <div style={{ margin: '32px 0' }}><Franja /></div>
      {items.length === 0
        ? <p className="x-empty">No queda nada. Por fin. Vuelve con el próximo drop o pide un custom.</p>
        : <div className="x-grid">{items.map((m, i) => <PieceCard key={m.product.id} item={m} view={view} index={i} />)}</div>}
    </>
  );
}
