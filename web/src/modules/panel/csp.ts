/*
 * Content-Security-Policy del panel (/panel). Scripts solo propios y con el
 * nonce de cada petición (Next lo pone en los suyos al leerlo de la cabecera
 * de la petición, ver proxy.ts). Estilos propios; 'unsafe-inline' en estilos
 * porque Next y React pueden inyectar <style>. Imágenes data: para el QR del
 * alta del TOTP y, si se pasa, el origen HTTPS de Supabase (fotos reales de
 * las piezas en Storage, para la ficha de un pedido). En desarrollo Next necesita eval.
 */
function httpsOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

export function panelCsp(nonce: string, dev: boolean, imageOrigin?: string): string {
  const img = httpsOrigin(imageOrigin);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${img ? ` ${img}` : ''}`,
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}
