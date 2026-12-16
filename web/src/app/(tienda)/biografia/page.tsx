import Link from 'next/link';
import { PARTE_DE_HORAS } from '@/data/expediente';

export const metadata = { title: 'Biografía', description: 'Quién hace SOAPBRXND y por qué sigue haciéndolo, aunque no quiera.', alternates: { canonical: '/biografia' } };

export default function Biografia() {
  const total = PARTE_DE_HORAS.reduce((s, r) => s + r.horas, 0);
  return (
    <>
      <p className="x-mono">02 BIOGRAFÍA · FICHA DEL EMPLEADO</p>
      <h1>Empleado del mes: <span className="x-red">nunca</span>.</h1>
      <div className="x-hero" style={{ borderBottom: 0, paddingTop: 24 }}>
        <div className="x-hero-main">
          <p className="x-lede">SOAPBRXND es una marca de ropa hecha a mano, con diseños por encargo para eventos y piezas que ya han llevado famosos. Cada prenda sale de un taller pequeño y de una persona que la odia un poco más cada hora que pasa cosiéndola.</p>
          <p className="x-lede">[BIOGRAFÍA PENDIENTE: nombre, de dónde viene, cómo empezó y con quién ha trabajado. Cuéntamela y la escribo con el mismo tono.]</p>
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
