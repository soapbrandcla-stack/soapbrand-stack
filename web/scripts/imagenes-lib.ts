/*
 * Preparar fotos para la web: de un original (JPG, PNG, WebP, TIFF, AVIF) a un maestro WebP + AVIF
 * de como mucho 2000 px (`<nombre>.webp`, el que se pone en public/ o en Supabase Storage; next/image
 * ya saca de ahí los anchos que pide cada pantalla) y, si se piden, copias a anchos fijos
 * (`<nombre>-<ancho>.webp|avif`) para usos fuera de Next (correo, redes, Open Graph).
 * Nunca agranda, aplica la orientación EXIF y quita los metadatos (GPS, cámara).
 * Lo usa scripts/imagenes.ts; aquí solo hay funciones para poder probarlas.
 */
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import sharp from 'sharp';

export const MAESTRO = 2000;
export const FORMATOS = ['webp', 'avif'] as const;
export type Formato = (typeof FORMATOS)[number];
export const ENTRADAS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif']);

/** Anchos que tiene sentido sacar de una foto de `original` px: nunca más grandes que el original. */
export function anchosPara(original: number, anchos: readonly number[]): number[] {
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

/** Originales que acabarían con el mismo nombre web (y se pisarían): `[nombre, [ficheros]]`. */
export function choques(ficheros: readonly string[]): [string, string[]][] {
  const porNombre = new Map<string, string[]>();
  for (const f of ficheros) porNombre.set(nombreWeb(f), [...(porNombre.get(nombreWeb(f)) ?? []), f]);
  return [...porNombre].filter(([, fs]) => fs.length > 1);
}

/** «640,1280» → [640, 1280]. Lanza un error si algún valor no es un entero positivo. */
export function leerAnchos(texto: string | undefined): number[] {
  if (!texto) return [];
  const anchos = texto.split(',').map((t) => Number(t.trim()));
  if (anchos.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error(`imagenes: anchos no válidos: «${texto}» (ejemplo: 640,1280)`);
  return anchos;
}

/** La salida no puede ser la carpeta de originales: se pisarían y, al repetir, se procesarían a sí mismos. */
export function mismaCarpeta(a: string, b: string): boolean {
  return resolve(a) === resolve(b);
}

export type Salida = { fichero: string; formato: Formato; ancho: number; alto: number; bytes: number };

/** Convierte un original: maestro (`<nombre>.<formato>`) y, si hay `anchos`, `<nombre>-<ancho>.<formato>`. */
export async function convertir(original: string, destino: string, anchos: readonly number[] = []): Promise<Salida[]> {
  await mkdir(destino, { recursive: true });
  // rotate() sin argumentos aplica la orientación EXIF antes de quitar los metadatos.
  const base = sharp(original).rotate();
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw new Error(`imagenes: no se puede leer ${original}`);
  // Con orientación EXIF 5–8 la foto está girada 90°: su ancho real es el alto guardado.
  const anchoReal = (meta.orientation ?? 1) >= 5 ? meta.height : meta.width;
  const nombre = nombreWeb(original);
  const trabajos: [string, number][] = [[nombre, Math.min(anchoReal, MAESTRO)]];
  for (const ancho of anchosPara(anchoReal, anchos)) trabajos.push([`${nombre}-${ancho}`, ancho]);
  const salidas: Salida[] = [];
  for (const [nombreSalida, ancho] of trabajos) {
    for (const formato of FORMATOS) {
      const fichero = join(destino, `${nombreSalida}.${formato}`);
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
