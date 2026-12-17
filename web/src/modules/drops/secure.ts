/*
 * Llaves y lista de espera: lo que se calcula SOLO en el servidor con secretos
 * de entorno que nunca llegan a la base ni al navegador. Puro y probado.
 *
 * - RATE_LIMIT_SECRET: HMAC de la red del cliente (IPv4 o /64 de IPv6) y de la
 *   sesión, para el freno de abusos. La base nunca ve una IP ni un hash
 *   reversible (sin el secreto no se puede probar las 2³² IPv4).
 * - DROP_KEY_SECRET: HMAC de cada código de llave. La base solo guarda eso.
 * - WAITLIST_SECRET: firma de los enlaces de baja de la lista de espera.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { KEY_ALPHABET, KEY_LENGTH, normalizeKey } from './domain';

/** Un secreto de entorno vale con 32 caracteres o más. Si no, null (y quien lo use se niega). */
export function readSecret(value: string | undefined | null): string | null {
  const v = (value ?? '').trim();
  return v.length >= 32 ? v : null;
}

const hmac = (secret: string, label: string, value: string) => createHmac('sha256', secret).update(`${label}|${value}`).digest('hex');

/** IPv6 completa en 8 grupos de 16 bits, o null si no se entiende. */
function ipv6Groups(ip: string): number[] | null {
  if (isIP(ip) !== 6) return null;
  let s = ip.split('%')[0]!;
  // IPv4 al final (::ffff:1.2.3.4) → dos grupos.
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const b = v4[1]!.split('.').map(Number);
    s = s.slice(0, -v4[1]!.length) + `${((b[0]! << 8) | b[1]!).toString(16)}:${((b[2]! << 8) | b[3]!).toString(16)}`;
  }
  const [head, tail] = s.includes('::') ? s.split('::') as [string, string] : [s, null];
  const h = head ? head.split(':') : [];
  const t = tail === null ? [] : tail ? tail.split(':') : [];
  const fill = tail === null ? [] : Array(8 - h.length - t.length).fill('0');
  const all = [...h, ...fill, ...t].map((g) => parseInt(g, 16));
  return all.length === 8 && all.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? all : null;
}

/**
 * Red del cliente para el freno: la IPv4 tal cual; una IPv6 agrupada por /64
 * (lo que suele tener una sola casa o máquina). La primera de x-forwarded-for,
 * que en Vercel pone la plataforma.
 */
export function clientNetwork(forwardedFor: string | null, realIp: string | null): string {
  const raw = ((forwardedFor ?? '').split(',')[0]!.trim() || (realIp ?? '').trim()).replace(/^\[(.*)\]$/, '$1');
  if (isIP(raw) === 4) return raw;
  const g = ipv6Groups(raw);
  if (!g) return 'desconocida';
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  return `${g.slice(0, 4).map((n) => n.toString(16)).join(':')}::/64`;
}

/** Huella de la red (RATE_LIMIT_SECRET). */
export const netHash = (secret: string, network: string) => hmac(secret, 'red', network);
/** Huella de la sesión del navegador (RATE_LIMIT_SECRET). */
export const sessionDigest = (secret: string, sessionId: string) => hmac(secret, 'sesion', sessionId);
/** Huella del email para el freno de «Avísame» (RATE_LIMIT_SECRET), en minúsculas. */
export const emailDigest = (secret: string, email: string) => hmac(secret, 'email', email.trim().toLowerCase());
/** Huella de un código de llave (DROP_KEY_SECRET), sobre el código normalizado. */
export const keyCodeHash = (secret: string, code: string) => hmac(secret, 'llave', normalizeKey(code));

/**
 * N códigos distintos de 10 signos del alfabeto sin ambiguos (50 bits), con el
 * generador fuerte de Node. 256 es múltiplo de 32: byte % 32 no tiene sesgo.
 */
export function newKeyCodes(count: number, rand: (n: number) => Buffer = randomBytes): string[] {
  const out = new Set<string>();
  for (let round = 0; out.size < count; round++) {
    // Repetir un código de 50 bits es casi imposible: si pasa más de unas veces, algo va mal.
    if (round >= 8) throw new Error('key_codes');
    const need = count - out.size;
    const bytes = rand(need * KEY_LENGTH);
    for (let i = 0; i < need; i++) {
      let c = '';
      for (let j = 0; j < KEY_LENGTH; j++) c += KEY_ALPHABET[bytes[i * KEY_LENGTH + j]! % 32];
      out.add(c);
    }
  }
  return [...out];
}

/** Token de un solo uso (64 hex, 256 bits). En la base solo va su SHA-256: con esta entropía no hace falta secreto. */
export const newToken = () => randomBytes(32).toString('hex');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Enlace de baja: «<id>.<HMAC>» con WAITLIST_SECRET. Sin estado: vale para cualquier correo de esa alta. */
export const withdrawToken = (secret: string, id: string) => `${id}.${hmac(secret, 'baja', id)}`;

/** El id de la alta si la firma es buena; si no, null. Comparación en tiempo constante. */
export function readWithdrawToken(secret: string, token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(token.trim());
  if (!m || !UUID.test(m[1]!)) return null;
  const want = Buffer.from(hmac(secret, 'baja', m[1]!), 'hex');
  return timingSafeEqual(want, Buffer.from(m[2]!, 'hex')) ? m[1]! : null;
}
