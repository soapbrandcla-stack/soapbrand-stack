import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PrintButton } from '@/components/panel/PrintButton';
import { addressLines, canWriteOrders, TABS } from '@/modules/orders/domain';
import { exportOrders } from '@/modules/orders/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Etiquetas de envío' };

const ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|o-\d+)$/;

/** ?ids=a&ids=b (formulario) o ?ids=a,b (enlace). Sin ids, la lista filtrada (estado y búsqueda). */
function readIds(raw: string | string[] | undefined): string[] {
  return [raw ?? []].flat().flatMap((x) => x.split(',')).map((x) => x.trim()).filter((x) => ID.test(x)).slice(0, 300);
}

export default async function Etiquetas({ searchParams }: { searchParams: Promise<{ ids?: string | string[]; estado?: string; q?: string }> }) {
  const me = await requireStaff('pedidos');
  if (!canWriteOrders(me.role)) redirect('/panel?sin-permiso=1');
  const sp = await searchParams;
  const ids = readIds(sp.ids);
  const tab = TABS.some((t) => t.key === sp.estado) ? sp.estado! : 'todos';
  const rows = await exportOrders({ ids: ids.length ? ids : null, tab, q: String(sp.q ?? ''), purpose: 'etiquetas' });
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb pn-noprint"><Link href="/panel/pedidos">Pedidos</Link><span aria-hidden="true">/</span><span>Etiquetas</span></nav>
      <header className="pn-head pn-noprint">
        <div>
          <span className="pn-m">Envíos · {rows.length} {rows.length === 1 ? 'etiqueta' : 'etiquetas'}</span>
          <h1>Etiquetas de envío</h1>
          <p>Nombre, dirección y nº de pedido. Al imprimir solo salen las etiquetas.</p>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href="/panel/pedidos">Volver a pedidos</Link>
          {rows.length > 0 && <PrintButton label="Imprimir etiquetas" />}
        </div>
      </header>
      {rows.length ? (
        <ul className="pn-labels" aria-label="Etiquetas">
          {rows.map((r) => (
            <li className="pn-label" key={r.number}>
              <span className="pn-mono pn-label-no">Pedido #{r.number}</span>
              <strong>{r.full_name}</strong>
              {addressLines(r.address, r.zone).map((l, i) => <span key={i}>{l}</span>)}
              {r.phone && <span className="pn-mono">{r.phone}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="pn-empty"><span className="pn-pin">Nada que imprimir</span><span className="pn-dim">Marca algún pedido en la lista o cambia el filtro.</span></div>
      )}
    </>
  );
}
