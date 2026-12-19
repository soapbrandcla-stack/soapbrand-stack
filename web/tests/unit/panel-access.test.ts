/*
 * El canje de la invitación va enganchado al acceso de siempre (/panel/acceso),
 * sin otra vía de entrada: tras el código del correo, quien no es del equipo
 * pero tiene una invitación vigente de su correo sigue al segundo factor; tras
 * el código de la app (aal2) se canjea y entra. Sin invitación, fuera como antes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

class Redirect extends Error { constructor(public url: string) { super(url); } }
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Redirect(url); } }));
vi.mock('@/modules/catalog/source', () => ({ isDemo: () => false }));

type Rpc = Record<string, () => { data: unknown; error: unknown }>;
let rpc: Rpc;
const calls: string[] = [];
const db = {
  rpc: vi.fn(async (fn: string) => { calls.push(fn); return (rpc[fn] ?? (() => ({ data: null, error: { message: 'no' } })))(); }),
  auth: {
    verifyOtp: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    mfa: {
      listFactors: vi.fn(async () => ({ data: { totp: [] as { id: string; status: string }[], all: [] } })),
      challengeAndVerify: vi.fn(async () => ({ error: null })),
      enroll: vi.fn(async () => ({ data: { id: 'f1', totp: { qr_code: 'data:image/svg+xml;x', secret: 'S' } }, error: null })),
      unenroll: vi.fn(async () => ({ error: null })),
    },
  },
};
vi.mock('@/lib/supabase-server', () => ({ supabaseUser: async () => db }));

const { startEnrollment, verifyAppCode, verifyEmailCode } = await import('@/modules/panel/access');

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const where = (p: Promise<unknown>) => p.then(() => 'sin redirección', (e: unknown) => (e instanceof Redirect ? e.url : String(e)));

beforeEach(() => { vi.clearAllMocks(); calls.length = 0; rpc = {}; });

describe('código del correo', () => {
  it('del equipo: al segundo factor, como siempre (sin mirar invitaciones)', async () => {
    rpc.admin_whoami = () => ({ data: { name: 'Albert', role: 'dueno' }, error: null });
    expect(await where(verifyEmailCode(form({ email: 'a@b.es', codigo: '123456' })))).toBe('/panel/acceso?paso=alta');
    expect(calls).not.toContain('panel_invite_mine');
  });

  it('con invitación vigente de su correo: sigue al alta de la app', async () => {
    rpc.panel_invite_mine = () => ({ data: true, error: null });
    expect(await where(verifyEmailCode(form({ email: 'ana@ejemplo.es', codigo: '123456' })))).toBe('/panel/acceso?paso=alta');
    expect(db.auth.signOut).not.toHaveBeenCalled();
  });

  it('sin invitación: fuera, como antes', async () => {
    rpc.panel_invite_mine = () => ({ data: false, error: null });
    expect(await where(verifyEmailCode(form({ email: 'x@ejemplo.es', codigo: '123456' })))).toBe('/panel/acceso?error=equipo');
    expect(db.auth.signOut).toHaveBeenCalled();
  });
});

describe('alta de la app', () => {
  it('con invitación vigente se puede dar de alta; sin ella, no', async () => {
    rpc.panel_invite_mine = () => ({ data: true, error: null });
    expect((await startEnrollment()).factor?.id).toBe('f1');
    rpc.panel_invite_mine = () => ({ data: false, error: null });
    expect(await startEnrollment()).toEqual({ error: 'equipo' });
  });
});

describe('código de la app (aal2)', () => {
  it('quien no es del equipo canjea su invitación y entra', async () => {
    let claimed = false;
    rpc.admin_whoami = () => ({ data: claimed ? { name: 'Ana', role: 'taller' } : null, error: null });
    rpc.panel_invite_claim = () => { claimed = true; return { data: { name: 'Ana', role: 'taller' }, error: null }; };
    expect(await where(verifyAppCode(form({ codigo: '123456', alta: '1', factor: 'f1' })))).toBe('/panel');
    expect(calls).toEqual(['admin_whoami', 'panel_invite_claim', 'admin_whoami']);
  });

  it('del equipo: entra sin canjear nada', async () => {
    rpc.admin_whoami = () => ({ data: { name: 'Albert', role: 'dueno' }, error: null });
    db.auth.mfa.listFactors.mockResolvedValueOnce({ data: { totp: [{ id: 'f9', status: 'verified' }], all: [] } });
    expect(await where(verifyAppCode(form({ codigo: '123456' })))).toBe('/panel');
    expect(calls).not.toContain('panel_invite_claim');
  });

  it('sin invitación que canjear: fuera', async () => {
    rpc.panel_invite_claim = () => ({ data: null, error: { message: 'no_invite' } });
    expect(await where(verifyAppCode(form({ codigo: '123456', alta: '1', factor: 'f1' })))).toBe('/panel/acceso?error=equipo');
    expect(db.auth.signOut).toHaveBeenCalled();
  });
});
