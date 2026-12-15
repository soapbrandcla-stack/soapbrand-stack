import Image from 'next/image';
import type { Foto as FotoData } from '@/data/colecciones';

/*
 * Foto editorial (colecciones) servida por next/image: AVIF o WebP al ancho que pide la pantalla, y diferida.
 * El tamaño final lo manda el CSS (aspect-ratio + object-fit); width/height solo dan la proporción de partida.
 */
export function Foto({ foto, sizes, style }: { foto: FotoData; sizes: string; style?: React.CSSProperties }) {
  return <Image src={foto.src} alt={foto.alt} width={960} height={1200} sizes={sizes} style={style} />;
}
