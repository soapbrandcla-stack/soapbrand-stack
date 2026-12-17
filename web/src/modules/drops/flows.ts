/*
 * Lo que hacen las acciones de servidor de llaves y lista de espera, con la base
 * y el correo inyectados (probado con dobles en tests/unit/drops-flows.test.ts).
 * A la base solo le llegan huellas: HMAC del código, de la sesión, de la red y
 * del email (con secretos de entorno que la base no tiene) y SHA-256 de tokens
 * aleatorios. Sin secretos, todo se niega con un mensaje claro.
 */
import { waitlistConfirmEmail } from '@/modules/mail/waitlist-email';
import type { Mail } from '@/modules/mail/order-email';
import { errorCode } from '@/modules/crm/errors';
import type { BatchData } from './forms';
import {
  emailDigest, keyCodeHash, netHash, newKeyCodes, newToken as randomToken, readWithdrawToken, sessionDigest, tokenHash, withdrawToken,
} from './secure';
import { keyCode, waitlistCode } from './store';

export type Rpc = <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<T>;

// ---------------------------------------------------------------------------
// Panel: generar un lote
// ---------------------------------------------------------------------------
export type BatchResult = { ok: true; batch: string; codes: string[] } | { ok: false; error: string };

/**
 * Genera los códigos con el generador fuerte de Node, manda a la base solo sus
 * HMAC (DROP_KEY_SECRET) y devuelve los códigos en claro UNA vez. Si un código
 * choca con uno existente (casi imposible), lo vuelve a intentar con otros.
 */
export async function generateBatch(dropId: string, data: BatchData, deps: { rpc: Rpc; keySecret: string | null }): Promise<BatchResult> {
  if (!deps.keySecret) return { ok: false, error: 'no_key_secret' };
  for (let attempt = 0; ; attempt++) {
    const codes = newKeyCodes(data.count);
    try {
      const out = await deps.rpc<{ name: string }>('admin_drop_keys_generate', {
        p_drop: dropId,
        p_data: { name: data.name, channel: data.channel, uses_per_key: data.uses_per_key, expires_at: data.expires_at,
          hashes: codes.map((c) => keyCodeHash(deps.keySecret!, c)) },
      });
      return { ok: true, batch: out.name, codes };
    } catch (e) {
      const code = errorCode((e as Error).message);
      if (code === 'key_collision' && attempt < 2) continue;
      return { ok: false, error: code };
    }
  }
}

// ---------------------------------------------------------------------------
// Tienda: canjear una llave
// ---------------------------------------------------------------------------
export type RedeemInput = { dropId: string; code: string; sessionId: string; network: string };

export async function redeemWithKey(
  input: RedeemInput, deps: { rpc: Rpc; rateSecret: string | null; keySecret: string | null },
): Promise<{ code: string; token?: string }> {
  if (!deps.rateSecret || !deps.keySecret) return { code: 'no_disponible' };
  try {
    const r = await deps.rpc<{ ok: boolean; error?: string; token?: string }>('drop_key_redeem', {
      p_drop: input.dropId,
      p_code_hash: keyCodeHash(deps.keySecret, input.code),
      p_session: sessionDigest(deps.rateSecret, input.sessionId),
      p_net: netHash(deps.rateSecret, input.network),
    });
    return r.ok && r.token ? { code: 'ok', token: r.token } : { code: keyCode(r.error) };
  } catch (e) {
    console.error('tienda: canjear llave', (e as Error).message);
    return { code: 'error' };
  }
}

// ---------------------------------------------------------------------------
// Tienda: «Avísame» (doble opt-in), confirmar y baja
// ---------------------------------------------------------------------------
export type WaitlistInput = { drop: { id: string; slug: string; name: string }; email: string; consent: boolean; hp: string; network: string };
export type WaitlistDeps = {
  rpc: Rpc;
  /** null si Resend no está configurado (y en pruebas y demo): entonces no se guarda ni se envía nada. */
  send: ((mail: Mail & { to: string }) => Promise<void>) | null;
  rateSecret: string | null;
  waitlistSecret: string | null;
  baseUrl: string;
  newToken?: () => string;
};

/**
 * Primer paso: deja la petición pendiente de confirmar y manda el correo con el
 * enlace de un solo uso (48 h) y el de baja. Sin correo configurado no se puede
 * confirmar, así que no se guarda nada. «Ya apuntado» y el campo trampa dan la
 * misma respuesta que una alta nueva (no se descubre quién está en la lista).
 */
export async function requestWaitlist(input: WaitlistInput, deps: WaitlistDeps): Promise<string> {
  if (!deps.send || !deps.rateSecret || !deps.waitlistSecret) return 'no_disponible';
  const token = (deps.newToken ?? randomToken)();
  let r: { status: string; id?: string };
  try {
    r = await deps.rpc('waitlist_join', {
      p_drop: input.drop.id, p_email: input.email, p_consent: input.consent, p_hp: input.hp,
      p_net: netHash(deps.rateSecret, input.network), p_email_hash: emailDigest(deps.rateSecret, input.email), p_token_hash: tokenHash(token),
    });
  } catch (e) {
    const code = waitlistCode((e as Error).message);
    if (code === 'error') console.error('tienda: lista de espera', (e as Error).message);
    return code;
  }
  if (r.status !== 'pending' || !r.id) return 'pendiente';
  const t = encodeURIComponent(withdrawToken(deps.waitlistSecret, r.id));
  const mail = waitlistConfirmEmail({
    dropName: input.drop.name,
    confirmUrl: `${deps.baseUrl}/lista-de-espera/confirmar?t=${token}`,
    withdrawUrl: `${deps.baseUrl}/lista-de-espera/baja?t=${t}`,
    oneClickUrl: `${deps.baseUrl}/api/lista-de-espera/baja?t=${t}`,
  });
  try {
    await deps.send({ ...mail, to: input.email.trim().toLowerCase() });
  } catch (e) {
    console.error('tienda: correo de confirmación de la lista de espera', (e as Error).message);
    return 'correo_error';
  }
  return 'pendiente';
}

const TOKEN = /^[0-9a-f]{64}$/;

/** Segundo paso: el enlace del correo. A la base solo llega el SHA-256 del token. */
export async function confirmWaitlist(token: string, rpc: Rpc): Promise<{ status: string; drop?: string; name?: string }> {
  if (!TOKEN.test(token)) return { status: 'invalid' };
  return rpc('waitlist_confirm', { p_token_hash: tokenHash(token) });
}

/** Baja con el enlace firmado (WAITLIST_SECRET): la firma se comprueba aquí; a la base solo llega el id. */
export async function withdrawWaitlist(token: string, deps: { rpc: Rpc; secret: string | null }): Promise<'ok' | 'invalid' | 'no_disponible'> {
  if (!deps.secret) return 'no_disponible';
  const id = readWithdrawToken(deps.secret, token);
  if (!id) return 'invalid';
  await deps.rpc('waitlist_withdraw', { p_id: id });
  return 'ok';
}
