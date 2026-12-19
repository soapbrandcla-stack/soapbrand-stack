import Link from 'next/link';
import { PARTE_DE_HORAS } from '@/data/expediente';
import { paragraphs } from '@/modules/content/domain';
import { siteTexts } from '@/modules/content/site';

export const metadata = { title: 'Biografía', description: 'Quién hace SOAPBRXND y por qué sigue haciéndolo, aunque no quiera.', alternates: { canonical: '/biografia' } };

export default async function Biografia() {
  const t = await siteTexts();
  const total = PARTE_DE_HORAS.reduce((s, r) => s + r.horas, 0);
  return (
    <>
      <p className="x-mono">02 BIOGRAFÍA · FICHA DEL EMPLEADO</p>
      <h1>Empleado del mes: <span className="x-red">nunca</span>.</h1>
      <div className="x-hero" style={{ borderBottom: 0, paddingTop: 24 }}>
        <div className="x-hero-main">
          {paragraphs(t['bio.quienes']!).map((p, i) => <p key={i} className="x-lede">{p}</p>)}
          <div><Link className="x-cta" href="/customs">Encárgame algo (si te atreves)</Link></div>
        </div>
        <aside className="x-hours" aria-labelledby="horas-bio">
          <div className="x-hours-head x-mono"><span id="horas-bio">PARTE DE HORAS</span><span className="x-red">{total} H</span></div>
          <table className="x-ts">
            <thead><tr><th scope="col" style={{ width: '24%' }}>Día</th><th scope="col" style={{ width: '58%' }}>Tarea</th><th scope="col" className="x-num" style={{ width: '18%' }}>Horas</th></tr></thead>
            <tbody>{PARTE_DE_HORAS.map((r) => <tr key={r.dia}><th scope="row">{r.dia}</th><td>{r.tarea}</td><td className="x-num">{r.horas}</td></tr>)}</tbody>
          </table>
        </aside>
      </div>
    </>
  );
}
