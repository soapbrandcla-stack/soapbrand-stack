// Mientras llega el Market (Supabase): un aviso sobrio, sin animaciones.
export default function Cargando() {
  return (
    <div className="pn-empty" role="status" aria-live="polite">
      <span className="pn-m">Market y stock</span>
      <span className="pn-dim">Cargando piezas…</span>
    </div>
  );
}
