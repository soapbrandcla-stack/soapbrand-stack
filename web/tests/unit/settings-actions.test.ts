/*
 * Acciones de Ajustes (invitaciones): la cuenta de acceso se prepara con el
 * correo que guardó la base (no con el que normalizó TS) y con el id de la
 * invitación; al revocar (y al invitar, por las caducadas) se limpian las
 * cuentas que el panel preparó y ya no sirven. Solo después de que la base
 * haya aceptado al dueño.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

class Redirect extends Error { constructor(public url: string) { super(url); } }
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Redirect(url); } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: <T,>(f: T) => f }));
vi.mock('@/modules/panel/auth', () => ({ currentStaff: async () => ({ id: 'o1', name: 'Albert', role: 'dueno', demo: false }), canSee: () => true }));

let rpcResult: { data: unknown; error: unknown };
const db = { rpc: vi.fn(async () => rpcResult) };
vi.mock('@/lib/supabase-server', () => ({ supabaseUser: async () => db }));
const prepareInviteAccount = vi.fn(async () => 'ok');
const removeStaleInviteAccounts = vi.fn(async () => 0);
vi.mock('@/modules/settings/provision', () => ({ prepareInviteAccount, removeStaleInviteAccounts }));

const { inviteMember, revokeInvite } = await import('@/modules/settings/actions');

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const where = (p: Promise<unknown>) => p.then(() => 'sin redirección', (e: unknown) => (e instanceof Redirect ? e.url : String(e)));
const ID = '11111111-2222-4333-8444-555555555555';

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('invitar', () => {
  it('prepara la cuenta con el correo que devolvió la base y el id de la invitación', async () => {
    rpcResult = { data: { id: ID, email: 'ana@ejemplo.es' }, error: null };
    // La base es quien normaliza: si su correo difiere del de TS, manda el suyo.
    db.rpc.mockResolvedValueOnce({ data: { id: ID, email: 'ana-db@ejemplo.es' }, error: null });
    expect(await where(inviteMember(form({ correo: 'Ana@Ejemplo.es', nombre: 'Ana', rol: 'tienda' }))))
      .toBe(`/panel/ajustes?aviso=invitacion&invitacion=${ID}#invitaciones`);
    expect(prepareInviteAccount).toHaveBeenCalledWith(ID, 'ana-db@ejemplo.es');
    expect(removeStaleInviteAccounts).toHaveBeenCalled();
  });

  it('si la base no acepta la invitación, no se toca ninguna cuenta', async () => {
    rpcResult = { data: null, error: { message: 'forbidden' } };
    expect(await where(inviteMember(form({ correo: 'ana@ejemplo.es', nombre: 'Ana', rol: 'tienda' })))).toMatch(/error=/);
    expect(prepareInviteAccount).not.toHaveBeenCalled();
    expect(removeStaleInviteAccounts).not.toHaveBeenCalled();
  });
});

describe('revocar', () => {
  it('revocada en la base, se borra la cuenta que el panel preparó (si ya no sirve)', async () => {
    rpcResult = { data: { id: ID }, error: null };
    expect(await where(revokeInvite(form({ id: ID })))).toBe('/panel/ajustes?aviso=invitacion_revocada#invitaciones');
    expect(db.rpc).toHaveBeenCalledWith('admin_invite_revoke', { p_id: ID });
    expect(removeStaleInviteAccounts).toHaveBeenCalled();
  });

  it('el aviso no habla de ningún enlace (no se manda ninguno): ese correo ya no puede entrar', async () => {
    const { Flash } = await import('@/components/panel/Flash');
    const el = Flash({ aviso: 'invitacion_revocada' }) as { props: { children: string } };
    expect(el.props.children).toBe('Invitación revocada: ese correo ya no puede entrar en el equipo.');
    expect(el.props.children).not.toMatch(/enlace/);
  });

  it('si la base no la revoca, no se borra nada', async () => {
    rpcResult = { data: null, error: { message: 'invite_closed' } };
    expect(await where(revokeInvite(form({ id: ID })))).toMatch(/error=invite_closed/);
    expect(removeStaleInviteAccounts).not.toHaveBeenCalled();
  });
});
