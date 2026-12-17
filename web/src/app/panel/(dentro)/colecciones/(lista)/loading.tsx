// Mientras llegan los drops (Supabase): un aviso sobrio, sin animaciones.
export default function Cargando() {
  return (
    <div className="pn-empty" role="status" aria-live="polite">
      <span className="pn-m">Colecciones y drops</span>
      <span className="pn-dim">Cargando drops…</span>
    </div>
  );
}
