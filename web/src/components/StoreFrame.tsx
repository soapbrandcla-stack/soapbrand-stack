/*
 * Marco de la tienda: aviso de demo, cabecera, <main> y pie. Lo ponen el
 * layout del grupo (tienda) y la página 404 general. El panel (/panel) no lo
 * usa: tiene su propio marco y no ejecuta la cabecera ni el pie.
 */
import { Footer, Header } from '@/components/Header';
import { isDemo } from '@/modules/catalog/source';

export function StoreFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      {isDemo() && <p className="tk-demo">Modo demo: catálogo de ejemplo, sin pagos</p>}
      <Header />
      <main className="tk-main">{children}</main>
      <Footer />
    </>
  );
}
