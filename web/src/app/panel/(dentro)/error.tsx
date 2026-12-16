'use client';
/*
 * Fallo al cargar una pantalla del panel: se queda en el marco del panel (con
 * su menú), sin detalles técnicos. El identificador sirve para buscar en los logs.
 */
import Link from 'next/link';

export default function PanelError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <div className="pn-empty" role="alert">
      <h1 className="pn-pin">Se ha atascado</h1>
      <p className="pn-dim">No hemos podido cargar esta pantalla. No se ha guardado ni cobrado nada a medias.</p>
      {digest && <p className="pn-dim pn-xsmall">Referencia: <span className="pn-mono">{digest}</span></p>}
      <p className="pn-actions">
        <button className="pn-btn is-main" type="button" onClick={() => retry()}>Volver a intentarlo</button>
        <Link className="pn-btn" href="/panel">Ir a Inicio</Link>
      </p>
    </div>
  );
}
