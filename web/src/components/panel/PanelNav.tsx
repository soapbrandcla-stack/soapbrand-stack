'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Role, Section } from '@/modules/panel/auth';

type Item = { key: Section; label: string; href: string; ready: boolean };
const GROUPS: { label: string; items: Item[] }[] = [
  { label: 'Operación', items: [
    { key: 'inicio', label: 'Inicio', href: '/panel', ready: true },
    { key: 'pedidos', label: 'Pedidos', href: '/panel/pedidos', ready: false },
    { key: 'market', label: 'Market y stock', href: '/panel/market', ready: false },
    { key: 'colecciones', label: 'Colecciones y drops', href: '/panel/colecciones', ready: false },
  ] },
  { label: 'CRM', items: [
    { key: 'customs', label: 'Customs', href: '/panel/customs', ready: true },
    { key: 'clientes', label: 'Clientes', href: '/panel/clientes', ready: true },
  ] },
  { label: 'Control', items: [
    { key: 'taller', label: 'Taller', href: '/panel/taller', ready: false },
    { key: 'finanzas', label: 'Finanzas', href: '/panel/finanzas', ready: false },
    { key: 'contenido', label: 'Contenido web', href: '/panel/contenido', ready: false },
    { key: 'ajustes', label: 'Ajustes', href: '/panel/ajustes', ready: false },
  ] },
];

export function PanelNav({ visible, counts, me, signOut }: {
  visible: Section[]; counts: Partial<Record<Section, { n: number; hot: boolean }>>;
  me: { name: string; role: Role; roleLabel: string; initials: string }; signOut: () => Promise<void>;
}) {
  const path = usePathname() ?? '/panel';
  const active = (i: Item) => (i.href === '/panel' ? path === '/panel' : path.startsWith(i.href));
  return (
    <nav aria-label="Panel" className="pn-nav">
      <Link href="/panel" className="pn-brand">
        <span className="pn-dot" aria-hidden="true" />
        <span><b>SOAPBRXND</b><span className="pn-m">Expediente interno</span></span>
      </Link>
      {GROUPS.map((g) => {
        const items = g.items.filter((i) => visible.includes(i.key));
        if (!items.length) return null;
        return (
          <div className="pn-group" key={g.label}>
            <span className="pn-m" style={{ padding: '0 12px' }}>{g.label}</span>
            <ul>
              {items.map((i) => (
                <li key={i.key}>
                  {i.ready ? (
                    <Link href={i.href} className="pn-ni" aria-current={active(i) ? 'page' : undefined}>
                      <span>{i.label}</span>
                      {counts[i.key]?.n ? <span className={'pn-k' + (counts[i.key]!.hot ? ' is-hot' : '')}>{counts[i.key]!.n}</span> : null}
                    </Link>
                  ) : (
                    <span className="pn-ni is-off" aria-disabled="true"><span>{i.label}</span><span className="pn-k">pronto</span></span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="pn-me">
        <span className="pn-avatar" aria-hidden="true">{me.initials}</span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13 }}>
          <span>{me.name}</span><span className="pn-m">{me.roleLabel}</span>
        </span>
        <form action={signOut}><button type="submit" className="pn-btn is-small">Salir</button></form>
      </div>
    </nav>
  );
}
