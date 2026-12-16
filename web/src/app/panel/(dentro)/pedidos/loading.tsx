// Mientras llegan los pedidos (Supabase): un aviso sobrio, sin animaciones.
export default function Cargando() {
  return (
    <div className="pn-empty" role="status" aria-live="polite">
      <span className="pn-m">Pedidos</span>
      <span className="pn-dim">Cargando pedidos…</span>
    </div>
  );
}
