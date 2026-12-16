import Link from 'next/link';

// Dentro del panel, un «no existe» se queda en el marco del panel (no en el de la tienda).
export default function PanelNotFound() {
  return (
    <div className="pn-empty">
      <h1 className="pn-pin">No está</h1>
      <p className="pn-dim">Esa página, ficha, pedido o encargo no existe (o se borró).</p>
      <p><Link className="pn-btn" href="/panel">Volver a Inicio</Link></p>
    </div>
  );
}
