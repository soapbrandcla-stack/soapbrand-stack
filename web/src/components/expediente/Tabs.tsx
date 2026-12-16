'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SECCIONES } from '@/data/expediente';

/* Pestañas de carpeta: 01 Colecciones … 06 Customs. */
export function Tabs() {
  const path = usePathname();
  return (
    <ul className="x-tabs">
      {SECCIONES.map((s) => {
        const on = path === s.href || path.startsWith(`${s.href}/`);
        return (
          <li key={s.href}>
            <Link href={s.href} aria-current={on ? 'page' : undefined} className={s.href === '/customs' ? 'is-custom' : undefined}>
              {s.n} {s.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
