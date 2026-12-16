/* Miniatura de una pieza en el panel: su foto real (la primera) o el hueco «Foto pendiente». Nunca el mockup. */
export function PieceThumb({ url, alt, size = 48 }: { url?: string | null; alt?: string | null; size?: number }) {
  return url
    ? <img className="pn-thumb" src={url} alt={alt ?? ''} width={size} height={size} loading="lazy" />
    : <span className="pn-thumb is-empty" data-todo="TODO-MATERIAL" aria-hidden="true">Foto pendiente</span>;
}
