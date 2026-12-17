/*
 * Lo que hacen las acciones de servidor de llaves y lista de espera, con la base
 * y el correo de mentira: qué se manda a la base (solo huellas), cuándo se manda
 * un correo (solo con Resend configurado) y qué pasa sin secretos.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { generateBatch, redeemWithKey, requestWaitlist, confirmWaitlist, withdrawWaitlist } from '@/modules/drops/flows';
import { emailDigest, keyCodeHash, netHash, readWithdrawToken, sessionDigest, withdrawToken } from '@/modules/drops/secure';
import { waitlistConfirmEmail } from '@/modules/mail/waitlist-email';
import { sendMail } from '@/modules/mail/send';

const RATE = 'r'.repeat(40), KEYS = 'k'.repeat(40), WAIT = 'w'.repeat(40);
const ID = '9b2f4c1e-0000-4000-8000-000000000001';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const DROP = { id: 'd1', slug: 'locked-drop', name: 'LOCKED DROP' };

describe('generar un lote (panel)', () => {
  const data = { name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 2, count: 4, expires_at: null };
  it('genera los códigos en el servidor y a la base solo le llegan sus HMAC', async () => {
    const rpc = vi.fn().mockResolvedValue({ batch_id: 'b', name: 'ST-TIKTOK', keys: 4 });
    const r = await generateBatch('d1', data, { rpc, keySecret: KEYS });
    expect(r).toMatchObject({ ok: true, batch: 'ST-TIKTOK' });
    if (!r.ok) throw new Error();
    expect(r.codes).toHaveLength(4);
    const [fn, args] = rpc.mock.calls[0]!;
    expect(fn).toBe('admin_drop_keys_generate');
    expect(args.p_data.hashes).toEqual(r.codes.map((c) => keyCodeHash(KEYS, c)));
    expect(args.p_data).not.toHaveProperty('count');
    for (const c of r.codes) expect(JSON.stringify(args)).not.toContain(c);
  });
  it('sin DROP_KEY_SECRET se niega y no toca la base', async () => {
    const rpc = vi.fn();
    expect(await generateBatch('d1', data, { rpc, keySecret: null })).toEqual({ ok: false, error: 'no_key_secret' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('si choca un código (casi imposible), lo intenta otra vez con códigos nuevos', async () => {
    const rpc = vi.fn().mockRejectedValueOnce(new Error('key_collision')).mockResolvedValue({ batch_id: 'b', name: 'ST-TIKTOK', keys: 4 });
    const r = await generateBatch('d1', data, { rpc, keySecret: KEYS });
    expect(r.ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0]![1].p_data.hashes).not.toEqual(rpc.mock.calls[1]![1].p_data.hashes);
  });
  it('los errores de la base vuelven como código', async () => {
    const rpc = vi.fn().mockRejectedValue(new Error('batch_taken'));
    expect(await generateBatch('d1', data, { rpc, keySecret: KEYS })).toEqual({ ok: false, error: 'batch_taken' });
  });
});

describe('canjear una llave (tienda)', () => {
  const base = { dropId: 'd1', code: 'k7mx2-qrpwz', sessionId: 'a'.repeat(64), network: '203.0.113.7' };
  it('manda a la base solo huellas: código (DROP_KEY_SECRET), sesión y red (RATE_LIMIT_SECRET)', async () => {
    const rpc = vi.fn().mockResolvedValue({ ok: true, token: 'f'.repeat(64), expires_at: 'x' });
    expect(await redeemWithKey(base, { rpc, rateSecret: RATE, keySecret: KEYS })).toEqual({ code: 'ok', token: 'f'.repeat(64) });
    expect(rpc).toHaveBeenCalledWith('drop_key_redeem', {
      p_drop: 'd1', p_code_hash: keyCodeHash(KEYS, 'K7MX2QRPWZ'), p_session: sessionDigest(RATE, 'a'.repeat(64)), p_net: netHash(RATE, '203.0.113.7'),
    });
    expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/K7MX2|203\.0\.113/);
  });
  it('sin alguno de los dos secretos se niega con un mensaje claro y no toca la base', async () => {
    const rpc = vi.fn();
    expect(await redeemWithKey(base, { rpc, rateSecret: null, keySecret: KEYS })).toEqual({ code: 'no_disponible' });
    expect(await redeemWithKey(base, { rpc, rateSecret: RATE, keySecret: null })).toEqual({ code: 'no_disponible' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('fallos de la llave → su código; algo raro → error', async () => {
    expect(await redeemWithKey(base, { rpc: vi.fn().mockResolvedValue({ ok: false, error: 'rate_limited' }), rateSecret: RATE, keySecret: KEYS })).toEqual({ code: 'rate_limited' });
    expect(await redeemWithKey(base, { rpc: vi.fn().mockRejectedValue(new Error('boom')), rateSecret: RATE, keySecret: KEYS })).toEqual({ code: 'error' });
  });
});

describe('«Avísame»: doble opt-in', () => {
  const input = { drop: DROP, email: ' Ana@Correo.ES ', consent: true, hp: '', network: '203.0.113.7' };
  const deps = (o: Partial<Parameters<typeof requestWaitlist>[1]> = {}) => ({
    rpc: vi.fn().mockResolvedValue({ status: 'pending', id: ID }),
    send: vi.fn().mockResolvedValue(undefined),
    rateSecret: RATE, waitlistSecret: WAIT, baseUrl: 'https://soapbrxnd.test', newToken: () => 'c'.repeat(64), ...o,
  });

  it('pendiente: guarda solo huellas y manda el correo de confirmación con el enlace de un solo uso y el de baja', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const d = deps({ send });
    expect(await requestWaitlist(input, d)).toBe('pendiente');
    expect(d.rpc).toHaveBeenCalledWith('waitlist_join', {
      p_drop: 'd1', p_email: ' Ana@Correo.ES ', p_consent: true, p_hp: '',
      p_net: netHash(RATE, '203.0.113.7'), p_email_hash: emailDigest(RATE, 'ana@correo.es'), p_token_hash: sha('c'.repeat(64)),
    });
    expect(d.send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe('ana@correo.es');
    expect(mail.text).toContain(`https://soapbrxnd.test/lista-de-espera/confirmar?t=${'c'.repeat(64)}`);
    const baja = /https:\/\/soapbrxnd\.test\/lista-de-espera\/baja\?t=([^\s"]+)/.exec(mail.text)![1]!;
    expect(readWithdrawToken(WAIT, decodeURIComponent(baja))).toBe(ID);
    expect(mail.headers['List-Unsubscribe']).toContain(`/api/lista-de-espera/baja?t=`);
    expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('ya confirmado o campo trampa: la misma respuesta y ningún correo', async () => {
    for (const status of ['already', 'ignored']) {
      const d = deps({ rpc: vi.fn().mockResolvedValue({ status }) });
      expect(await requestWaitlist(input, d)).toBe('pendiente');
      expect(d.send).not.toHaveBeenCalled();
    }
  });

  it('sin Resend configurado (pruebas, demo o sin claves) no se envía nada ni se guarda nada', async () => {
    const d = deps({ send: null });
    expect(await requestWaitlist(input, d)).toBe('no_disponible');
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it('sin RATE_LIMIT_SECRET o WAITLIST_SECRET se niega igual', async () => {
    for (const o of [{ rateSecret: null }, { waitlistSecret: null }]) {
      const d = deps(o);
      expect(await requestWaitlist(input, d)).toBe('no_disponible');
      expect(d.rpc).not.toHaveBeenCalled();
      expect(d.send).not.toHaveBeenCalled();
    }
  });

  it('errores de la base → su código, sin correo; si falla el correo, lo dice', async () => {
    const d = deps({ rpc: vi.fn().mockRejectedValue(new Error('rate_limited')) });
    expect(await requestWaitlist(input, d)).toBe('rate_limited');
    expect(d.send).not.toHaveBeenCalled();
    const e = deps({ send: vi.fn().mockRejectedValue(new Error('resend_500')) });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await requestWaitlist(input, e)).toBe('correo_error');
    spy.mockRestore();
  });
});

describe('confirmar y darse de baja', () => {
  it('confirmar: manda a la base el SHA-256 del token; un token mal formado ni llega', async () => {
    const rpc = vi.fn().mockResolvedValue({ status: 'ok', drop: 'locked-drop', name: 'LOCKED DROP' });
    expect(await confirmWaitlist('c'.repeat(64), rpc)).toEqual({ status: 'ok', drop: 'locked-drop', name: 'LOCKED DROP' });
    expect(rpc).toHaveBeenCalledWith('waitlist_confirm', { p_token_hash: sha('c'.repeat(64)) });
    const never = vi.fn();
    expect(await confirmWaitlist('<script>', never)).toEqual({ status: 'invalid' });
    expect(never).not.toHaveBeenCalled();
  });
  it('baja: comprueba la firma en el servidor y pasa el id; firma mala o sin secreto, nada', async () => {
    const rpc = vi.fn().mockResolvedValue('ok');
    expect(await withdrawWaitlist(withdrawToken(WAIT, ID), { rpc, secret: WAIT })).toBe('ok');
    expect(rpc).toHaveBeenCalledWith('waitlist_withdraw', { p_id: ID });
    const never = vi.fn();
    expect(await withdrawWaitlist(withdrawToken('x'.repeat(40), ID), { rpc: never, secret: WAIT })).toBe('invalid');
    expect(await withdrawWaitlist(withdrawToken(WAIT, ID), { rpc: never, secret: null })).toBe('no_disponible');
    expect(never).not.toHaveBeenCalled();
  });
});

describe('correo de confirmación', () => {
  const m = waitlistConfirmEmail({ dropName: 'Sweet <Temptation>', confirmUrl: 'https://s.test/lista-de-espera/confirmar?t=abc',
    withdrawUrl: 'https://s.test/lista-de-espera/baja?t=x.y', oneClickUrl: 'https://s.test/api/lista-de-espera/baja?t=x.y' });
  it('asunto claro, enlace de confirmar, 48 h y enlace de baja; HTML escapado', () => {
    expect(m.subject).toBe('Confirma tu aviso de Sweet <Temptation> · SOAPBRXND');
    expect(m.text).toContain('https://s.test/lista-de-espera/confirmar?t=abc');
    expect(m.text).toContain('48 horas');
    expect(m.text).toContain('https://s.test/lista-de-espera/baja?t=x.y');
    expect(m.html).toContain('Sweet &lt;Temptation&gt;');
    expect(m.html).not.toContain('<Temptation>');
    expect(m.headers).toEqual({ 'List-Unsubscribe': '<https://s.test/api/lista-de-espera/baja?t=x.y>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  });
  it('sendMail manda las cabeceras de baja a Resend', async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: true });
    await sendMail({ ...m, to: 'a@b.es' }, { apiKey: 're_x', from: 'S <s@s.test>', fetchFn: fetchFn as unknown as typeof fetch });
    expect(JSON.parse(fetchFn.mock.calls[0]![1].body).headers).toEqual(m.headers);
  });
});
