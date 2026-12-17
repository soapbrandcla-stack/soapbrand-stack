/*
 * Llaves y lista de espera en la tienda (lo puro): las cookies (permisos de
 * compra y sesión del freno) y los mensajes. Probado. Las huellas con secretos
 * están en ./secure.ts y las acciones de servidor en ./store-actions.ts.
 */
import { randomBytes } from 'node:crypto';

/** Cookie httpOnly con los tokens de los permisos (uno por llave canjeada), separados por puntos. 24 h. */
export const GRANTS_COOKIE = 'sbx_llaves';
/** Cookie httpOnly con un id aleatorio de sesión, solo para el freno de intentos de llave. 24 h. */
export const SESSION_COOKIE = 'sbx_sesion';
export const COOKIE_MAX_AGE = 86_400;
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

/** El id de sesión de la cookie si tiene forma de id; si no, uno nuevo (y hay que guardarlo). */
export function sessionIdOf(value: string | null | undefined): { id: string; fresh: boolean } {
  return value && TOKEN.test(value) ? { id: value, fresh: false } : { id: randomBytes(32).toString('hex'), fresh: true };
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
  no_disponible: 'Ahora mismo no podemos comprobar llaves. Inténtalo más tarde.',
  error: 'No hemos podido comprobar la llave. Inténtalo de nuevo en un momento.',
};

/** Lo que vuelve en ?avisame=… */
export const WAITLIST_MESSAGES: Record<string, string> = {
  pendiente: 'Te hemos mandado un correo para confirmarlo. Hasta que abras su enlace (tienes 48 horas) no te apuntamos. Si ya estabas apuntado, no hace falta nada más.',
  invalid_email: 'Ese email no parece un email. Revísalo.',
  consent_required: 'Para avisarte necesitamos que marques la casilla.',
  waitlist_closed: 'La lista de espera de este drop ya está cerrada.',
  rate_limited: 'Hemos recibido muchas altas seguidas desde tu conexión o para ese email, y no hemos guardado esta. Prueba más tarde.',
  no_disponible: 'Ahora mismo no podemos apuntar a nadie a la lista de espera. Prueba más tarde.',
  correo_error: 'No hemos podido mandarte el correo de confirmación. Inténtalo de nuevo en un momento.',
  error: 'No hemos podido apuntarte. Inténtalo de nuevo en un momento.',
};

const KNOWN_KEY = ['key_invalid', 'key_expired', 'key_used_up', 'not_key_phase', 'rate_limited'];
const KNOWN_WAIT = ['invalid_email', 'consent_required', 'waitlist_closed', 'rate_limited'];
export const keyCode = (e: string | undefined | null) => (e && KNOWN_KEY.includes(e) ? e : 'error');
export const waitlistCode = (message: string) => KNOWN_WAIT.find((k) => message.includes(k)) ?? 'error';
