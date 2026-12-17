/*
 * Llaves y lista de espera: lo que se calcula en el servidor con secretos que
 * nunca llegan a la base (HMAC de la red, de la sesión y de los códigos), los
 * códigos nuevos (generador fuerte de Node) y los enlaces de confirmar y de baja.
 */
import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KEY_ALPHABET, KEY_LENGTH } from '@/modules/drops/domain';
import {
  clientNetwork, keyCodeHash, netHash, newKeyCodes, newToken, readSecret, readWithdrawToken, sessionDigest, tokenHash, withdrawToken,
} from '@/modules/drops/secure';

const SECRET = 's'.repeat(40);

describe('red del cliente (para el freno)', () => {
  it('IPv4: la dirección; la primera de x-forwarded-for', () => {
    expect(clientNetwork('203.0.113.7, 10.0.0.1', null)).toBe('203.0.113.7');
    expect(clientNetwork(null, '198.51.100.1')).toBe('198.51.100.1');
    expect(clientNetwork('::ffff:203.0.113.9', null)).toBe('203.0.113.9');
  });
  it('IPv6: agrupada por /64 (todo un /64 cuenta como una red)', () => {
    const a = clientNetwork('2001:db8:1:2:aaaa:bbbb:cccc:dddd', null);
    expect(a).toBe('2001:db8:1:2::/64');
    expect(clientNetwork('2001:0db8:0001:0002::1', null)).toBe(a);
    expect(clientNetwork('2001:db8:1:2::ffff', null)).toBe(a);
    expect(clientNetwork('2001:db8:1:3::1', null)).not.toBe(a);
    expect(clientNetwork('2001:db8::1', null)).toBe('2001:db8:0:0::/64');
    expect(clientNetwork('[2001:db8:1:2::1]', null)).toBe(a);
  });
  it('sin IP legible: una red «desconocida» (no se cae)', () => {
    expect(clientNetwork(null, null)).toBe('desconocida');
    expect(clientNetwork('basura', null)).toBe('desconocida');
  });
});

describe('secretos del servidor', () => {
  it('solo valen con 32 caracteres o más; si no, null', () => {
    expect(readSecret(undefined)).toBeNull();
    expect(readSecret('corto')).toBeNull();
    expect(readSecret(SECRET)).toBe(SECRET);
  });
  it('HMAC-SHA256 con el secreto (nunca SHA-256 a secas), separado por uso', () => {
    const n = netHash(SECRET, '203.0.113.7');
    expect(n).toMatch(/^[0-9a-f]{64}$/);
    expect(n).toBe(createHmac('sha256', SECRET).update('red|203.0.113.7').digest('hex'));
    expect(n).not.toBe(createHash('sha256').update('203.0.113.7').digest('hex'));
    expect(n).not.toBe(netHash('t'.repeat(40), '203.0.113.7'));
    expect(sessionDigest(SECRET, 'abc')).not.toBe(netHash(SECRET, 'abc'));
  });
  it('código de llave: HMAC del código normalizado', () => {
    expect(keyCodeHash(SECRET, ' k7mx2-qrpwz ')).toBe(keyCodeHash(SECRET, 'K7MX2QRPWZ'));
    expect(keyCodeHash(SECRET, 'K7MX2QRPWZ')).toBe(createHmac('sha256', SECRET).update('llave|K7MX2QRPWZ').digest('hex'));
  });
});

describe('códigos nuevos (generador fuerte de Node)', () => {
  it('N códigos distintos de 10 signos del alfabeto sin ambiguos', () => {
    const codes = newKeyCodes(200);
    expect(codes).toHaveLength(200);
    expect(new Set(codes).size).toBe(200);
    for (const c of codes) expect(c).toMatch(new RegExp(`^[${KEY_ALPHABET}]{${KEY_LENGTH}}$`));
  });
  it('sin sesgo: byte % 32 con 256 múltiplo de 32 (todos los signos salen)', () => {
    const seen = new Set(newKeyCodes(300).join(''));
    expect(seen.size).toBe(32);
  });
  it('usa los bytes que le dan', () => {
    const zeros = (n: number) => Buffer.alloc(n, 0);
    let calls = 0;
    const codes = newKeyCodes(1, (n) => { calls++; return zeros(n); });
    expect(codes).toEqual(['AAAAAAAAAA']);
    expect(calls).toBe(1);
  });
});

describe('tokens de un solo uso (confirmar la lista de espera)', () => {
  it('64 hex aleatorios; en la base solo su SHA-256', () => {
    const t = newToken();
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(newToken()).not.toBe(t);
    expect(tokenHash(t)).toBe(createHash('sha256').update(t).digest('hex'));
  });
});

describe('enlace de baja firmado', () => {
  const ID = '9b2f4c1e-0000-4000-8000-000000000001';
  it('id + firma HMAC; se lee con el mismo secreto', () => {
    const t = withdrawToken(SECRET, ID);
    expect(t.startsWith(`${ID}.`)).toBe(true);
    expect(readWithdrawToken(SECRET, t)).toBe(ID);
  });
  it('firma de otro secreto, cambiada o mal formada: null', () => {
    const t = withdrawToken(SECRET, ID);
    expect(readWithdrawToken('t'.repeat(40), t)).toBeNull();
    expect(readWithdrawToken(SECRET, t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'))).toBeNull();
    expect(readWithdrawToken(SECRET, withdrawToken(SECRET, ID).replace(ID, '9b2f4c1e-0000-4000-8000-000000000002'))).toBeNull();
    for (const bad of ['', 'x', `${ID}`, `${ID}.zz`, 'no-uuid.' + 'a'.repeat(64)]) expect(readWithdrawToken(SECRET, bad)).toBeNull();
  });
});
