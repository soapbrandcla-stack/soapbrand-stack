import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PanelNav } from '@/components/panel/PanelNav';
import { attention, initials } from '@/modules/crm/domain';
import { listCustoms } from '@/modules/crm/source';
import { listOrders } from '@/modules/orders/source';
import { signOut } from '@/modules/panel/access';
import { ACCESS, canSee, currentStaff, ROLE_LABEL, type Section } from '@/modules/panel/auth';
import '../panel.css';

export const metadata: Metadata = { title: { default: 'Panel', template: '%s · Panel' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  const visible = (Object.keys(ACCESS) as Section[]).filter((s) => canSee(me.role, s));
  const counts: Partial<Record<Section, { n: number; hot: boolean }>> = {};
  if (canSee(me.role, 'customs')) {
    const customs = await listCustoms().catch(() => []);
    const open = customs.filter((c) => c.stage === 'solicitud' || attention(c));
    counts.customs = { n: open.length, hot: customs.some((c) => attention(c)) };
  }
  if (canSee(me.role, 'pedidos')) {
    // Por hacer: pagados, preparando y a revisar. En neón si hay alguno a revisar.
    const k = (await listOrders().catch(() => null))?.counts;
    if (k) counts.pedidos = { n: (k.paid ?? 0) + (k.preparing ?? 0) + (k.needs_attention ?? 0), hot: (k.needs_attention ?? 0) > 0 };
  }
  return (
    <div className="pn">
      <a className="pn-skip" href="#contenido">Saltar al contenido</a>
      <div className="pn-side">
        <PanelNav visible={visible} counts={counts} signOut={signOut}
          me={{ name: me.name, role: me.role, roleLabel: ROLE_LABEL[me.role], initials: initials(me.name, '') }} />
      </div>
      <main className="pn-main" id="contenido" tabIndex={-1}>
        {me.demo && <p className="pn-banner" role="note">MODO DEMO · datos de ejemplo del diseño, nada se guarda. Con Supabase configurado, el panel pide acceso.</p>}
        {children}
      </main>
    </div>
  );
}
