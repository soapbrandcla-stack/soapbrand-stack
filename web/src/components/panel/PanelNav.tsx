'use client';
/*
 * Menú del panel. Móvil primero: en pantallas estrechas es una barra con la
 * marca y un botón «Menú» que despliega las secciones; desde 900 px es el menú
 * lateral de siempre. Las secciones que aún no existen se agrupan en una línea
 * («Pronto: …») en móvil y salen apagadas en el lateral.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { Role, Section } from '@/modules/panel/roles';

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
  const [open, setOpen] = useState(false);
  const active = (i: Item) => (i.href === '/panel' ? path === '/panel' : path.startsWith(i.href));
  const soon = GROUPS.flatMap((g) => g.items).filter((i) => !i.ready && visible.includes(i.key)).map((i) => i.label);
  return (
    <nav aria-label="Panel" className="pn-nav">
      <div className="pn-bar">
        <Link href="/panel" className="pn-brand" onClick={() => setOpen(false)}>
          <span className="pn-dot" aria-hidden="true" />
          <span><b>SOAPBRXND</b><span className="pn-m">Expediente interno</span></span>
        </Link>
        <button type="button" className="pn-btn is-small pn-menu-btn" aria-expanded={open} aria-controls="pn-menu" onClick={() => setOpen((o) => !o)}>
          Menú
        </button>
      </div>
      <div id="pn-menu" className={'pn-menu' + (open ? ' is-open' : '')}>
        {GROUPS.map((g) => {
          const items = g.items.filter((i) => visible.includes(i.key));
          if (!items.length) return null;
          return (
            <div className={'pn-group' + (items.some((i) => i.ready) ? '' : ' is-soon')} key={g.label}>
              <span className="pn-m pn-group-label">{g.label}</span>
              <ul>
                {items.map((i) => i.ready ? (
                  <li key={i.key}>
                    <Link href={i.href} className="pn-ni" aria-current={active(i) ? 'page' : undefined} onClick={() => setOpen(false)}>
                      <span>{i.label}</span>
                      {counts[i.key]?.n ? <span className={'pn-k' + (counts[i.key]!.hot ? ' is-hot' : '')}>{counts[i.key]!.n}</span> : null}
                    </Link>
                  </li>
                ) : (
                  <li key={i.key} className="pn-ni is-off"><span>{i.label}</span><span className="pn-k">(pronto)</span></li>
                ))}
              </ul>
            </div>
          );
        })}
        {soon.length > 0 && <p className="pn-soon pn-dim">Pronto: {soon.join(', ')}.</p>}
        <div className="pn-me">
          <span className="pn-avatar" aria-hidden="true">{me.initials}</span>
          <span className="pn-me-who"><span>{me.name}</span><span className="pn-m">{me.roleLabel}</span></span>
          <form action={signOut}><button type="submit" className="pn-btn is-small">Salir</button></form>
        </div>
      </div>
    </nav>
  );
}
