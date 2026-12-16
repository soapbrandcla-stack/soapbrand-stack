/*
 * Opciones de las cookies de sesión de Supabase (solo el panel las usa).
 * httpOnly: ningún script del navegador las lee (el panel no usa el cliente
 * de Supabase en el navegador). secure: solo por HTTPS en producción.
 * sameSite lax: no viajan en peticiones de otros sitios salvo navegación.
 */
import type { CookieOptionsWithName } from '@supabase/ssr';

export function panelCookieOptions(env: string | undefined = process.env.NODE_ENV): CookieOptionsWithName {
  return { httpOnly: true, secure: env === 'production', sameSite: 'lax' };
}
