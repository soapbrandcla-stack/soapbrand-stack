import { FotoReal } from '../FotoReal';

/*
 * Miniatura de una pieza en el panel: su foto real (la primera, por next/image a 48 px)
 * o el hueco «Foto pendiente» (un borde discontinuo, sin texto). Nunca el mockup.
 */
export function PieceThumb({ url, alt }: { url?: string | null; alt?: string | null }) {
  const empty = <span className="pn-thumb is-empty" data-todo="TODO-MATERIAL" aria-hidden="true" />;
  return url ? <FotoReal photo={{ url, alt: alt ?? '' }} className="pn-thumb" sizes="48px" fallback={empty} /> : empty;
}
