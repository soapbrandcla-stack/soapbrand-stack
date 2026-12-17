import Link from 'next/link';
import { DropForm } from '@/components/panel/DropParts';
import { Flash } from '@/components/panel/Flash';
import { canWriteDrops } from '@/modules/drops/domain';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Nueva colección' };

export default async function NuevaColeccion({ searchParams }: { searchParams: Promise<{ aviso?: string; error?: string }> }) {
  const me = await requireStaff('colecciones');
  const sp = await searchParams;
  return (
    <>
      <nav className="pn-crumb pn-m" aria-label="Migas"><Link href="/panel/colecciones">Colecciones y drops</Link><span aria-hidden="true">/</span><span>Nueva</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">Operación · lanzamientos</span>
          <h1>Nueva colección</h1>
          <p>Nace en borrador: no sale en la web hasta que la quites de borrador y llegue su fecha.</p>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <section className="pn-card" aria-labelledby="fechas">
        <h2 id="fechas" tabIndex={-1}>Ficha y fechas</h2>
        <DropForm drop={null} canWrite={canWriteDrops(me.role)} slugLocked={false} />
      </section>
    </>
  );
}
