/*
 * Hueco neutro de una pieza sin foto real todavía (decisión del dueño, 16/12:
 * en la tienda y en el panel solo fotos reales; el mockup pixel es de la lavandería).
 * Es un SVG con la proporción de las fotos (4:5), así reserva su sitio desde el
 * primer pintado y no mueve nada (CLS). Usa la clase de las imágenes de la tienda
 * (tk-art) y el color del texto que lo rodea, sin estilos nuevos.
 * data-todo marca el material que falta: TODO-MATERIAL.
 */
export function FotoPendiente({ label, decorative = false, className = 'tk-art' }: { label?: string; decorative?: boolean; className?: string }) {
  const text = label ? `Foto pendiente: ${label}` : 'Foto pendiente';
  return (
    <svg className={className} viewBox="0 0 400 500" data-todo="TODO-MATERIAL" role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : text} aria-hidden={decorative ? true : undefined} preserveAspectRatio="xMidYMid meet">
      <rect x="1" y="1" width="398" height="498" fill="currentColor" fillOpacity=".04" stroke="currentColor" strokeOpacity=".28" strokeWidth="2" strokeDasharray="10 8" />
      <text x="200" y="258" textAnchor="middle" fill="currentColor" fillOpacity=".7" fontFamily="var(--mono)" fontSize="26" letterSpacing="3">FOTO PENDIENTE</text>
    </svg>
  );
}
