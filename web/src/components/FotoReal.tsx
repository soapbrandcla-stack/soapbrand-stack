import Image from 'next/image';
import type { ReactNode } from 'react';
import { isProjectPhoto } from '@/modules/catalog/photos';

/*
 * Foto real de una pieza (Supabase Storage, ya recodificada en WebP sin metadatos)
 * servida por next/image: AVIF o WebP al ancho que pide `sizes`, diferida salvo
 * la portada de la ficha (`preload`). width/height son los reales (o 4:5 en filas
 * antiguas); la caja la fija el CSS de cada sitio (aspect-ratio 4/5 + object-fit),
 * así que la página no se mueve al cargar (CLS 0). Una foto que no sea del bucket
 * del proyecto no se pide: sale `fallback` («Foto pendiente»).
 */
export type FotoRealData = { url: string; alt: string; width?: number | null; height?: number | null };

export function FotoReal({ photo, alt, sizes, preload = false, className, fallback }: {
  photo: FotoRealData; alt?: string; sizes: string; preload?: boolean; className?: string; fallback: ReactNode;
}) {
  if (!isProjectPhoto(photo.url, process.env.NEXT_PUBLIC_SUPABASE_URL)) return <>{fallback}</>;
  return (
    <Image src={photo.url} alt={alt ?? photo.alt} width={photo.width || 1600} height={photo.height || 2000} sizes={sizes}
      className={className} preload={preload} loading={preload ? 'eager' : 'lazy'} fetchPriority={preload ? 'high' : undefined} />
  );
}
