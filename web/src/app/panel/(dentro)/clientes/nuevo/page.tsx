import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { saveCustomer } from '@/modules/crm/actions';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Nuevo cliente' };

export default async function NuevoCliente({ searchParams }: { searchParams: Promise<{ error?: string; aviso?: string }> }) {
  await requireStaff('clientes');
  const { error, aviso } = await searchParams;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/clientes">Clientes</Link><span aria-hidden="true">/</span><span>Nuevo</span></nav>
      <header className="pn-head"><div><h1>Añadir cliente</h1><p>Si el email ya existe, se completa su ficha; no se duplica.</p></div></header>
      <Flash error={error} aviso={aviso} />
      <form action={saveCustomer} className="pn-card pn-form">
        <label className="pn-field"><span className="pn-m">Email</span><input className="pn-in" name="email" type="email" required autoComplete="off" /></label>
        <label className="pn-field"><span className="pn-m">Nombre</span><input className="pn-in" name="nombre" maxLength={120} /></label>
        <label className="pn-field"><span className="pn-m">Teléfono</span><input className="pn-in" name="telefono" maxLength={30} /></label>
        <label className="pn-field"><span className="pn-m">Ciudad</span><input className="pn-in" name="ciudad" maxLength={120} /></label>
        <label className="pn-field"><span className="pn-m">Tipo</span>
          <select className="pn-in" name="tipo" defaultValue="particular">
            <option value="particular">Particular</option><option value="artista">Artista o agencia</option><option value="empresa">Empresa o evento</option>
          </select>
        </label>
        <label className="pn-field"><span className="pn-m">Etiquetas (separadas por comas)</span><input className="pn-in" name="etiquetas" placeholder="VIP, Boda" /></label>
        <p className="pn-dim is-wide" style={{ margin: 0 }}>El consentimiento para correos solo lo da el cliente (lista de espera o compra). Aquí no se marca.</p>
        <div className="is-wide"><button className="pn-btn is-main" type="submit">Guardar cliente</button></div>
      </form>
    </>
  );
}
