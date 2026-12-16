/*
 * Fotos reales de las piezas en Supabase Storage (bucket público «productos»).
 * Lo sube el servidor con la sesión del usuario (nunca la clave de servicio):
 * las políticas del bucket dejan escribir solo al equipo con rol dueño o tienda.
 * Se comprueba el tipo real por la cabecera de bytes (no por la extensión ni por
 * lo que diga el navegador), tamaño ≤ 8 MB, nombre generado (uuid) y alt obligatorio.
 * El cliente de Storage y la llamada a la base se pasan desde fuera (tests con dobles).
 */
import { errorCode } from '@/modules/crm/errors';

export const BUCKET = 'productos';
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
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
  const kind = sniffImage(i.bytes);
  if (!kind) return { ok: false, error: 'image_type' };
  const origin = projectOrigin(i.supabaseUrl);
  if (!origin) return { ok: false, error: 'storage_not_configured' };
  const name = i.uuid();
  if (!UUID.test(name)) return { ok: false, error: 'error' };
  const path = `${i.productId}/${name}.${kind.ext}`;
  const up = await i.storage.upload(path, i.bytes, { contentType: kind.mime, upsert: false, cacheControl: '31536000' });
  if (up.error) return { ok: false, error: 'upload_error' };
  const url = publicUrl(origin, path);
  const { data, error } = await i.rpc('admin_product_image_add', { p_product: i.productId, p_url: url, p_alt: alt });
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

/** Nuevo orden al pulsar «Subir» o «Bajar» en una foto (null si no se puede mover). */
export function moveImage(ids: string[], id: string, dir: 'up' | 'down'): string[] | null {
  const i = ids.indexOf(id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
