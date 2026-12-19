/*
 * Invitar no manda ningún correo: la cuenta de acceso (Supabase Auth) se crea
 * con la API de administración (createUser, con el correo ya confirmado), nunca
 * con inviteUserByEmail ni magic links. Sin clave de servicio, no se llama a nada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const admin = { createUser: vi.fn(), inviteUserByEmail: vi.fn(), generateLink: vi.fn() };
const createClient = vi.fn(() => ({ auth: { admin } }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

const { ensureAuthUser } = await import('@/modules/settings/provision');

const env = { ...process.env };
beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proyecto.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { process.env = { ...env }; });

describe('cuenta de acceso de una persona invitada', () => {
  it('se crea con el correo confirmado y sin enviar nada', async () => {
    admin.createUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    expect(await ensureAuthUser('ana@ejemplo.es')).toBe('ok');
    expect(admin.createUser).toHaveBeenCalledWith({ email: 'ana@ejemplo.es', email_confirm: true });
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(admin.generateLink).not.toHaveBeenCalled();
    expect(createClient).toHaveBeenCalledWith('https://proyecto.supabase.co', 'clave-de-prueba', { auth: { persistSession: false, autoRefreshToken: false } });
  });

  it('si ya existía, vale igual', async () => {
    admin.createUser.mockResolvedValue({ data: null, error: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' } });
    expect(await ensureAuthUser('ana@ejemplo.es')).toBe('ok');
  });

  it('sin clave de servicio, no se llama a nada; un fallo se dice sin enseñar detalles', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await ensureAuthUser('ana@ejemplo.es')).toBe('sin_clave');
    expect(createClient).not.toHaveBeenCalled();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
    admin.createUser.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', status: 500, message: 'boom' } });
    expect(await ensureAuthUser('ana@ejemplo.es')).toBe('error');
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain('clave-de-prueba');
  });
});
