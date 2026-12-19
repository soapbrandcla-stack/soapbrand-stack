// Mientras llegan el equipo y los ajustes (Supabase): un aviso sobrio, sin animaciones.
export default function Cargando() {
  return (
    <div className="pn-empty" role="status" aria-live="polite">
      <span className="pn-m">Ajustes y equipo</span>
      <span className="pn-dim">Cargando ajustes…</span>
    </div>
  );
}
