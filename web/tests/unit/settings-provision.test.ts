/*
 * Invitar no manda ningún correo: la cuenta de acceso (Supabase Auth) se crea
 * con la API de administración (createUser, con el correo ya confirmado), nunca
 * con inviteUserByEmail ni magic links, y su id se guarda en la invitación
 * (invite_account_set: solo esa cuenta la canjea). Al revocar o caducar, las
 * cuentas que el panel preparó y ya no sirven se borran (invite_accounts_stale +
 * deleteUser). Sin clave de servicio, no se llama a nada. Solo en el servidor.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const admin = { createUser: vi.fn(), deleteUser: vi.fn(), inviteUserByEmail: vi.fn(), generateLink: vi.fn() };
const rpc = vi.fn();
const createClient = vi.fn(() => ({ auth: { admin }, rpc }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

const { prepareInviteAccount, removeStaleInviteAccounts } = await import('@/modules/settings/provision');

const env = { ...process.env };
const logged = () => JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proyecto.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
  vi.spyOn(console, 'error').mockImplementation(() => {});
  rpc.mockResolvedValue({ data: null, error: null });
});
afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); });

describe('cuenta de acceso de una persona invitada', () => {
  it('se crea con el correo confirmado, sin enviar nada, y su id queda en la invitación', async () => {
    admin.createUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    expect(await prepareInviteAccount('inv-1', 'ana@ejemplo.es')).toBe('ok');
    expect(admin.createUser).toHaveBeenCalledWith({ email: 'ana@ejemplo.es', email_confirm: true });
    expect(rpc).toHaveBeenCalledWith('invite_account_set', { p_invite: 'inv-1', p_user: 'u1', p_created: true });
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(admin.generateLink).not.toHaveBeenCalled();
    expect(createClient).toHaveBeenCalledWith('https://proyecto.supabase.co', 'clave-de-prueba', { auth: { persistSession: false, autoRefreshToken: false } });
  });

  it('si ya existía, vale igual: la base la busca por el correo guardado y no la marca como creada por el panel', async () => {
    admin.createUser.mockResolvedValue({ data: null, error: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' } });
    expect(await prepareInviteAccount('inv-1', 'ana@ejemplo.es')).toBe('ok');
    expect(rpc).toHaveBeenCalledWith('invite_account_set', { p_invite: 'inv-1', p_user: null, p_created: false });
  });

  it('si la base no la acepta (otro correo, invitación cerrada), se dice sin enseñar detalles', async () => {
    admin.createUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    rpc.mockResolvedValue({ data: null, error: { message: 'account_mismatch' } });
    expect(await prepareInviteAccount('inv-1', 'ana@ejemplo.es')).toBe('error');
    expect(logged()).not.toContain('clave-de-prueba');
  });

  it('sin clave de servicio, no se llama a nada; un fallo se dice sin enseñar detalles', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await prepareInviteAccount('inv-1', 'ana@ejemplo.es')).toBe('sin_clave');
    expect(createClient).not.toHaveBeenCalled();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
    admin.createUser.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', status: 500, message: 'boom' } });
    expect(await prepareInviteAccount('inv-1', 'ana@ejemplo.es')).toBe('error');
    expect(rpc).not.toHaveBeenCalled();
    expect(logged()).not.toContain('clave-de-prueba');
  });
});

describe('cuentas de invitaciones revocadas o caducadas', () => {
  it('borra las que la base da por sobrantes (preparadas por el panel, sin canjear ni staff)', async () => {
    rpc.mockResolvedValue({ data: ['u1', 'u2'], error: null });
    admin.deleteUser.mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValueOnce({ data: null, error: { code: 'user_not_found', status: 404, message: 'x' } });
    expect(await removeStaleInviteAccounts()).toBe(1);
    expect(rpc).toHaveBeenCalledWith('invite_accounts_stale');
    expect(admin.deleteUser.mock.calls).toEqual([['u1'], ['u2']]);
    expect(logged()).not.toContain('clave-de-prueba');
  });

  it('sin clave de servicio o si la base falla, no borra nada', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await removeStaleInviteAccounts()).toBe(0);
    expect(createClient).not.toHaveBeenCalled();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await removeStaleInviteAccounts()).toBe(0);
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });
});

describe('la clave de servicio solo en el servidor', () => {
  it('provision.ts y supabase-service.ts se niegan a cargarse en el navegador', async () => {
    vi.stubGlobal('window', {});
    vi.resetModules();
    await expect(import('@/modules/settings/provision')).rejects.toThrow(/servidor/);
    await expect(import('@/lib/supabase-service')).rejects.toThrow(/servidor/);
  });

  it('ningún archivo «use client» los importa', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } };
    walk(fileURLToPath(new URL('../../src', import.meta.url)));
    const offenders = files.filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /^\s*['"]use client['"]/.test(src) && /settings\/provision|lib\/supabase-service/.test(src);
    });
    expect(files.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });
});
