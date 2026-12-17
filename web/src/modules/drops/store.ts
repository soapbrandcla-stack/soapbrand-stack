/*
 * Llaves y lista de espera en la tienda (lo puro): la cookie con los permisos
 * de compra, el hash de la sesión para el freno y los mensajes. Probado.
 * Las acciones de servidor están en ./store-actions.ts.
 */
import { createHash } from 'node:crypto';

/** Cookie httpOnly con los tokens de los permisos (uno por llave canjeada), separados por puntos. */
export const GRANTS_COOKIE = 'sbx_llaves';
export const MAX_GRANTS = 5;
const TOKEN = /^[0-9a-f]{64}$/;

export function parseGrants(value: string | null | undefined): string[] {
  return (value ?? '').split('.').filter((t) => TOKEN.test(t)).slice(0, MAX_GRANTS);
}

/** El permiso nuevo primero; sin repetidos y como mucho 5 (los más viejos salen). */
export function addGrant(current: string[], token: string): string[] {
  if (!TOKEN.test(token)) return current;
  return [token, ...current.filter((t) => t !== token)].slice(0, MAX_GRANTS);
}

/**
 * Sesión para el freno de intentos: hash de la IP (la primera de x-forwarded-for,
 * que en Vercel pone la plataforma). La base nunca ve la IP.
 */
export function sessionHash(forwardedFor: string | null, realIp: string | null): string {
  const ip = (forwardedFor ?? '').split(',')[0]!.trim() || (realIp ?? '').trim() || 'desconocida';
  return createHash('sha256').update(`sbx-llave|${ip}`).digest('hex');
}

/** Lo que vuelve en ?llave=… → mensaje claro, sin bromas. */
export const KEY_MESSAGES: Record<string, string> = {
  ok: 'Llave aceptada. Ya puedes comprar las piezas de este drop durante 24 horas o hasta que abra para todo el mundo.',
  key_invalid: 'Esa llave no existe. Revisa que la has copiado bien (10 letras y números).',
  key_expired: 'Esa llave ha caducado o ya no vale.',
  key_used_up: 'Esa llave ya se ha usado todas las veces que permitía.',
  not_key_phase: 'Este drop no está en la fase de llave: ahora mismo no se puede usar ninguna.',
  rate_limited: 'Demasiados intentos seguidos. Espera una hora y vuelve a probar.',
  vacia: 'Escribe la llave antes de enviarla.',
  error: 'No hemos podido comprobar la llave. Inténtalo de nuevo en un momento.',
};

/** Lo que vuelve en ?avisame=… */
export const WAITLIST_MESSAGES: Record<string, string> = {
  ok: 'Apuntado. Te avisaremos por correo de este drop y de nada más.',
  invalid_email: 'Ese email no parece un email. Revísalo.',
  consent_required: 'Para avisarte necesitamos que marques la casilla.',
  waitlist_closed: 'La lista de espera de este drop ya está cerrada.',
  rate_limited: 'Hemos recibido muchas altas seguidas y no hemos guardado esta. Prueba más tarde.',
  error: 'No hemos podido apuntarte. Inténtalo de nuevo en un momento.',
};

const KNOWN_KEY = ['key_invalid', 'key_expired', 'key_used_up', 'not_key_phase', 'rate_limited'];
const KNOWN_WAIT = ['invalid_email', 'consent_required', 'waitlist_closed', 'rate_limited'];
export const keyCode = (e: string | undefined | null) => (e && KNOWN_KEY.includes(e) ? e : 'error');
export const waitlistCode = (message: string) => KNOWN_WAIT.find((k) => message.includes(k)) ?? 'error';
