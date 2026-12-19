// Mientras llegan los textos (Supabase): un aviso sobrio, sin animaciones.
export default function Cargando() {
  return (
    <div className="pn-empty" role="status" aria-live="polite">
      <span className="pn-m">Contenido web</span>
      <span className="pn-dim">Cargando textos…</span>
    </div>
  );
}
