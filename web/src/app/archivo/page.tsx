import { PieceCard } from '@/components/expediente/PieceCard';
import { archiveItems } from '@/modules/catalog/market';
import { getCatalog } from '@/modules/catalog/source';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Archivo', description: 'Todo lo que hice, lo que vendí y lo que me arrepiento de haber cosido.', alternates: { canonical: '/archivo' } };

export default async function Archivo() {
  const view = await getCatalog();
  const items = archiveItems(view);
  return (
    <>
      <p className="x-mono">04 ARCHIVO · EXPEDIENTES CERRADOS</p>
      <h1>Archivo</h1>
      <p className="x-lede">Todo lo que hice, lo que vendí y lo que me arrepiento de haber cosido. Que es casi todo. Lo vendido se archiva solo.</p>
      {items.length === 0
        ? <p className="x-empty" style={{ marginTop: 32 }}>Todavía no se ha vendido nada. No sé si alegrarme.</p>
        : <div className="x-grid" style={{ marginTop: 32 }}>{items.map((m, i) => <PieceCard key={m.product.id} item={m} view={view} index={i} />)}</div>}
    </>
  );
}
