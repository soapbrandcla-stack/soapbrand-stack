/*
 * Content-Security-Policy del panel (/panel). Scripts solo propios y con el
 * nonce de cada petición (Next lo pone en los suyos al leerlo de la cabecera
 * de la petición, ver proxy.ts). Estilos propios; 'unsafe-inline' en estilos
 * porque Next y React pueden inyectar <style>. Imágenes data: para el QR del
 * alta del TOTP. En desarrollo Next necesita eval.
 */
export function panelCsp(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}
