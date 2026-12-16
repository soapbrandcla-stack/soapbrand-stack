'use client';
/* Abre el diálogo de impresión del navegador (sin JS, Ctrl/Cmd + P hace lo mismo). */
export function PrintButton({ label = 'Imprimir' }: { label?: string }) {
  return <button type="button" className="pn-btn is-main" onClick={() => window.print()}>{label}</button>;
}
