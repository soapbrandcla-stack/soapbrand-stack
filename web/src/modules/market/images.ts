/*
 * Fotos reales de las piezas en Supabase Storage (bucket público «productos»).
 * Lo sube el servidor con la sesión del usuario (nunca la clave de servicio):
 * las políticas del bucket dejan escribir solo al equipo con rol dueño o tienda.
 * Antes de subir: tamaño ≤ 4 MB (el cuerpo de una función de Vercel no pasa de
 * 4,5 MB), tipo real por la cabecera de bytes (no por la extensión ni por lo que
 * diga el navegador) y, sobre todo, se RECODIFICA con sharp: se abre de verdad
 * (lo que no es una imagen no pasa y lo que vaya pegado detrás se pierde), se
 * gira según su EXIF, se quitan TODOS los metadatos (GPS, cámara, autor: RGPD,
 * minimización) y se guarda en WebP con el lado largo de 2400 px como mucho.
 * Nombre generado (uuid) y alt obligatorio.
 * El cliente de Storage y la llamada a la base se pasan desde fuera (tests con dobles).
 */
import sharp from 'sharp';
import { errorCode } from '@/modules/crm/errors';

export const BUCKET = 'productos';
/** Lo que pesa como mucho la foto que se sube (el formulario lleva algo más: bodySizeLimit de next.config.ts). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Lado largo de la foto guardada. next/image saca de ahí los anchos que pide cada pantalla. */
export const MAX_SIDE = 2400;
/** Píxeles que se aceptan al abrir una foto (un móvil de 50 MP cabe; una «bomba» de píxeles, no). */
export const MAX_INPUT_PIXELS = 60_000_000;
export const MAX_IMAGES = 12;

export type ImageKind = { mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'; ext: 'jpg' | 'png' | 'webp' | 'avif' };

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));

/** JPEG, PNG, WebP o AVIF según sus primeros bytes; null si es otra cosa. */
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return { mime: 'image/png', ext: 'png' };
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  // AVIF: caja «ftyp» con la marca principal avif/avis, o avif entre las marcas compatibles.
  if (b.length >= 16 && ascii(b, 4, 4) === 'ftyp') {
    const size = Math.min(b.length, ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0);
    const brands = [ascii(b, 8, 4)];
    for (let i = 16; i + 4 <= size; i += 4) brands.push(ascii(b, i, 4));
    if (brands.some((x) => x === 'avif' || x === 'avis')) return { mime: 'image/avif', ext: 'avif' };
  }
  return null;
}

/** Origen https del proyecto de Supabase, o null. */
export function projectOrigin(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

export const publicUrl = (origin: string, path: string) => `${origin}/storage/v1/object/public/${BUCKET}/${path}`;

/** Ruta dentro del bucket a partir de la URL pública (solo si es de este proyecto y de este bucket). */
export function pathFromUrl(origin: string, url: string): string | null {
  const base = publicUrl(origin, '');
  return url.startsWith(base) && /^[A-Za-z0-9_/-]+\.(jpg|png|webp|avif)$/.test(url.slice(base.length)) ? url.slice(base.length) : null;
}

export type StorageBucket = {
  upload(path: string, body: Uint8Array, opts: { contentType: string; upsert: false; cacheControl: string }): Promise<{ error: { message: string } | null }>;
  remove(paths: string[]): Promise<{ error: { message: string } | null }>;
};
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type Reencoded = { ok: true; bytes: Uint8Array; width: number; height: number } | { ok: false; error: 'image_unreadable' | 'image_too_big' };

/**
 * Abre la foto y la vuelve a escribir: orientación EXIF aplicada, sin ningún
 * metadato (sharp no copia EXIF, XMP, IPTC ni ICC si no se le pide), WebP y
 * como mucho MAX_SIDE px de lado largo (nunca agranda). Solo la primera imagen
 * de un archivo animado.
 */
export async function reencodeImage(bytes: Uint8Array, maxPixels = MAX_INPUT_PIXELS): Promise<Reencoded> {
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: maxPixels, failOn: 'error' })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { ok: true, bytes: new Uint8Array(data), width: info.width, height: info.height };
  } catch (e) {
    return { ok: false, error: /pixel limit/i.test(String((e as Error)?.message)) ? 'image_too_big' : 'image_unreadable' };
  }
}

export type UploadInput = {
  productId: string; bytes: Uint8Array; alt: string;
  supabaseUrl: string | undefined; storage: StorageBucket; rpc: Rpc; uuid: () => string;
};
export type UploadResult = { ok: true; id: string; url: string } | { ok: false; error: string };

export async function uploadProductImage(i: UploadInput): Promise<UploadResult> {
  const alt = i.alt.replace(/\s+/g, ' ').trim();
  if (!UUID.test(i.productId)) return { ok: false, error: 'unknown_product' };
  if (!alt || alt.length > 200) return { ok: false, error: 'alt_required' };
  if (!i.bytes.length) return { ok: false, error: 'image_missing' };
  if (i.bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'image_too_big' };
  if (!sniffImage(i.bytes)) return { ok: false, error: 'image_type' };
  const origin = projectOrigin(i.supabaseUrl);
  if (!origin) return { ok: false, error: 'storage_not_configured' };
  const img = await reencodeImage(i.bytes);
  if (!img.ok) return { ok: false, error: img.error };
  const name = i.uuid();
  if (!UUID.test(name)) return { ok: false, error: 'error' };
  const path = `${i.productId}/${name}.webp`;
  const up = await i.storage.upload(path, img.bytes, { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
  if (up.error) return { ok: false, error: 'upload_error' };
  const url = publicUrl(origin, path);
  const { data, error } = await i.rpc('admin_product_image_add', { p_product: i.productId, p_url: url, p_alt: alt, p_width: img.width, p_height: img.height });
  if (error) {
    // Sin fila en la base, el archivo sobra: se borra (si falla, queda huérfano pero invisible).
    await i.storage.remove([path]).catch(() => null);
    return { ok: false, error: errorCode(error.message) };
  }
  return { ok: true, id: String(data), url };
}

/** Quita la foto de la ficha (la base devuelve su URL) y luego el archivo del bucket. */
export async function removeProductImage(i: { id: string; supabaseUrl: string | undefined; storage: StorageBucket; rpc: Rpc }): Promise<{ ok: true; fileRemoved: boolean } | { ok: false; error: string }> {
  if (!UUID.test(i.id)) return { ok: false, error: 'unknown_image' };
  const { data, error } = await i.rpc('admin_product_image_remove', { p_id: i.id });
  if (error) return { ok: false, error: errorCode(error.message) };
  const origin = projectOrigin(i.supabaseUrl);
  const path = origin ? pathFromUrl(origin, String(data ?? '')) : null;
  if (!path) return { ok: true, fileRemoved: false };
  const rm = await i.storage.remove([path]).catch(() => ({ error: { message: 'remove' } }));
  return { ok: true, fileRemoved: !rm.error };
}

/** Nuevo orden al pulsar «Mover antes» o «Mover después» en una foto (null si no se puede mover). */
export function moveImage(ids: string[], id: string, dir: 'up' | 'down'): string[] | null {
  const i = ids.indexOf(id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
