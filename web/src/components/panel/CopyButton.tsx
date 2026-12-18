'use client';
/* Copia un texto al portapapeles (sin JS, el texto se puede seleccionar a mano). */
import { useState } from 'react';

export function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState<'ok' | 'no' | null>(null);
  return (
    <>
      <button type="button" className="pn-btn" onClick={() => navigator.clipboard?.writeText(text).then(() => setDone('ok'), () => setDone('no')) ?? setDone('no')}>
        {label}
      </button>
      <span className="pn-dim pn-small" role="status">{done === 'ok' ? 'Copiado.' : done === 'no' ? 'No se ha podido copiar: selecciónalo a mano.' : ''}</span>
    </>
  );
}
