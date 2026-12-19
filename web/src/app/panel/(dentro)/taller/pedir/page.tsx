import Link from 'next/link';
import { CopyButton } from '@/components/panel/CopyButton';
import { PrintButton } from '@/components/panel/PrintButton';
import { requireStaff } from '@/modules/panel/auth';
import { madridToday, orderListText, shortDay } from '@/modules/workshop/domain';
import { getMaterials, workshopNow } from '@/modules/workshop/source';

export const metadata = { title: 'Material por pedir' };

/** «Pedir lo marcado»: la lista de lo que está en «Pedir», por proveedor. No se envía nada a nadie. */
export default async function Pedir() {
  await requireStaff('taller');
  const { materials } = await getMaterials();
  const text = orderListText(materials, shortDay(madridToday(workshopNow())));
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb pn-noprint"><Link href="/panel/taller">Taller</Link><span aria-hidden="true">/</span><span>Material por pedir</span></nav>
      <header className="pn-head pn-noprint">
        <div>
          <h1>Material por pedir</h1>
          <p>Lo marcado como «Pedir», por proveedor. No se envía nada: cópialo en un correo o un mensaje, o imprímelo.</p>
        </div>
        <div className="pn-actions"><CopyButton text={text} label="Copiar la lista" /><PrintButton label="Imprimir" /></div>
      </header>
      <figure className="pn-wk-figure">
        <figcaption className="pn-m pn-dim pn-noprint">Lista para copiar o imprimir</figcaption>
        <pre className="pn-card pn-pre pn-wk-list">{text}</pre>
      </figure>
    </>
  );
}
