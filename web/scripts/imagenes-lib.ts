/*
 * Preparar fotos para la web: de un original (JPG, PNG, HEIC exportado, TIFF, WebP…) a WebP y AVIF
 * en varios anchos, sin agrandar nunca la foto y sin metadatos (GPS, cámara).
 * Lo usa scripts/imagenes.ts; aquí solo hay funciones para poder probarlas.
 */
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import sharp from 'sharp';

/** Anchos por defecto: móvil, tablet/retina móvil y escritorio. */
export const ANCHOS = [640, 1280, 2000] as const;
export const FORMATOS = ['webp', 'avif'] as const;
export type Formato = (typeof FORMATOS)[number];
export const ENTRADAS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif']);

/** Anchos que tiene sentido sacar de una foto de `original` px: nunca más grandes que el original. */
export function anchosPara(original: number, anchos: readonly number[] = ANCHOS): number[] {
  const validos = anchos.filter((w) => w < original);
  // Si el original es más estrecho que alguno de los anchos, se guarda también a su tamaño real.
  if (validos.length < anchos.length) validos.push(original);
  return [...new Set(validos)].sort((a, b) => a - b);
}

/** «Look 1 FINAL.JPG» → «look-1-final»: nombres de fichero seguros para URLs. */
export function nombreWeb(fichero: string): string {
  return basename(fichero, extname(fichero))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imagen';
}

export type Salida = { fichero: string; formato: Formato; ancho: number; alto: number; bytes: number };

/** Convierte un original a todos los anchos y formatos en `destino` (`<nombre>-<ancho>.<formato>`). */
export async function convertir(original: string, destino: string, anchos: readonly number[] = ANCHOS): Promise<Salida[]> {
  await mkdir(destino, { recursive: true });
  // rotate() sin argumentos aplica la orientación EXIF antes de quitar los metadatos.
  const base = sharp(original).rotate();
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw new Error(`imagenes: no se puede leer ${original}`);
  // Con orientación EXIF 5–8 la foto está girada 90°: su ancho real es el alto guardado.
  const ancho0 = (meta.orientation ?? 1) >= 5 ? meta.height : meta.width;
  const nombre = nombreWeb(original);
  const salidas: Salida[] = [];
  for (const ancho of anchosPara(ancho0, anchos)) {
    for (const formato of FORMATOS) {
      const fichero = join(destino, `${nombre}-${ancho}.${formato}`);
      const img = base.clone().resize({ width: ancho, withoutEnlargement: true });
      const out = formato === 'webp' ? img.webp({ quality: 80 }) : img.avif({ quality: 55 });
      const info = await out.toFile(fichero);
      salidas.push({ fichero, formato, ancho: info.width, alto: info.height, bytes: info.size });
    }
  }
  return salidas;
}

/** Todos los originales de una carpeta (sin entrar en subcarpetas). */
export async function originales(carpeta: string): Promise<string[]> {
  const nombres = await readdir(carpeta);
  const ficheros: string[] = [];
  for (const n of nombres.sort()) {
    const ruta = join(carpeta, n);
    if (ENTRADAS.has(extname(n).toLowerCase()) && (await stat(ruta)).isFile()) ficheros.push(ruta);
  }
  return ficheros;
}
