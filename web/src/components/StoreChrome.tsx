'use client';
/*
 * La tienda lleva cabecera, pie y su <main>; el panel interno (/panel) tiene
 * su propio marco. Se decide en el cliente para no volver dinámica la tienda.
 */
import { usePathname } from 'next/navigation';

export function StoreChrome({ demo, header, footer, children }: { demo: React.ReactNode; header: React.ReactNode; footer: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname() ?? '';
  if (path === '/panel' || path.startsWith('/panel/')) return <>{children}</>;
  return (
    <>
      {demo}
      {header}
      <main className="tk-main">{children}</main>
      {footer}
    </>
  );
}
