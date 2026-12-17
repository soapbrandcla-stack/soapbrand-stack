/*
 * Fotos reales de las piezas: solo las del bucket público «productos» del propio
 * proyecto de Supabase. Una URL de otro sitio (otro proyecto, otra web) no se pinta
 * nunca: cada visita mandaría la IP y el navegador del cliente a un tercero (RGPD)
 * y ese tercero podría cambiar la foto. Puro: lo usan next.config.ts y FotoReal.
 */
const BUCKET_PATH = '/storage/v1/object/public/productos/';
/** Carpeta y nombre que admite la base (admin_product_image_add) y que genera el servidor al subir. */
const FILE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg|png|avif)$/;

function httpsOrigin(url: string | undefined): URL | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

/** ¿Es una foto del bucket «productos» de este proyecto (y sin nada raro en la ruta)? */
export function isProjectPhoto(url: string, supabaseUrl: string | undefined): boolean {
  const o = httpsOrigin(supabaseUrl);
  if (!o) return false;
  const base = `${o.origin}${BUCKET_PATH}`;
  return url.startsWith(base) && FILE.test(url.slice(base.length));
}

/** El único sitio remoto que next/image puede optimizar: el bucket del proyecto (null sin Supabase https). */
export function photoRemotePattern(supabaseUrl: string | undefined) {
  const o = httpsOrigin(supabaseUrl);
  return o ? { protocol: 'https' as const, hostname: o.hostname, port: o.port, pathname: `${BUCKET_PATH}**`, search: '' } : null;
}
