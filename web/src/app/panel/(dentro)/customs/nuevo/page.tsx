import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { createCustom } from '@/modules/crm/actions';
import { getCustomer } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Nuevo custom' };

export default async function NuevoCustom({ searchParams }: { searchParams: Promise<{ cliente?: string; error?: string; aviso?: string }> }) {
  await requireStaff('customs');
  const { cliente, error, aviso } = await searchParams;
  const who = cliente ? await getCustomer(cliente) : null;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/customs">Customs</Link><span aria-hidden="true">/</span><span>Nuevo</span></nav>
      <header className="pn-head"><div><h1>Nuevo custom</h1><p>Entra como solicitud. El presupuesto y las piezas se añaden en el encargo.</p></div></header>
      <Flash error={error} aviso={aviso} />
      <form action={createCustom} className="pn-card pn-form">
        {who ? (
          <p className="is-wide" style={{ margin: 0 }}>Para <Link href={`/panel/clientes/${who.id}`}>{who.name || who.email}</Link><input type="hidden" name="cliente" value={who.id} /></p>
        ) : (
          <>
            <label className="pn-field"><span className="pn-m">Email del cliente</span><input className="pn-in" name="email" type="email" required autoComplete="off" /></label>
            <label className="pn-field"><span className="pn-m">Nombre</span><input className="pn-in" name="nombre" maxLength={120} /></label>
          </>
        )}
        <label className="pn-field is-wide"><span className="pn-m">Qué es</span><input className="pn-in" name="titulo" required maxLength={160} placeholder="Chaqueta pintada a mano" /></label>
        <label className="pn-field"><span className="pn-m">Evento</span><input className="pn-in" name="evento" maxLength={120} placeholder="Boda, gira, apertura…" /></label>
        <label className="pn-field"><span className="pn-m">Fecha del evento</span><input className="pn-in" name="fecha_evento" type="date" /></label>
        <label className="pn-field"><span className="pn-m">Entrega</span><input className="pn-in" name="entrega" type="date" /></label>
        <label className="pn-field is-wide"><span className="pn-m">Briefing</span><textarea className="pn-in" name="briefing" rows={4} maxLength={8000} /></label>
        <div className="is-wide"><button className="pn-btn is-main" type="submit">Abrir encargo</button></div>
      </form>
    </>
  );
}
