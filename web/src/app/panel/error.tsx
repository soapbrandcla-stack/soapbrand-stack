'use client';
/*
 * Fallo en el propio marco del panel (por ejemplo, Supabase no responde al
 * comprobar la sesión): pantalla mínima del panel, nunca la de la tienda.
 */
import Link from 'next/link';
import './panel.css';

export default function PanelFrameError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="pn">
      <main className="pn-door">
        <div className="pn-card" role="alert">
          <h1 className="pn-door-title">El panel no responde</h1>
          <p className="pn-dim">No hemos podido comprobar tu sesión. Si estabas guardando algo, vuelve a abrir el pedido o la ficha y comprueba qué quedó guardado antes de repetirlo.</p>
          <p className="pn-actions">
            <button className="pn-btn is-main" type="button" onClick={() => retry()}>Volver a intentarlo</button>
            <Link className="pn-btn" href="/panel/acceso">Ir al acceso</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
