/*
 * Cuenta de acceso de una persona invitada (Supabase Auth). El acceso del panel
 * no crea usuarios (signInWithOtp con shouldCreateUser: false y altas cerradas
 * en Supabase), así que, tras crear la invitación, el servidor prepara la cuenta
 * con la API de administración: createUser con el correo ya confirmado, que NO
 * manda ningún correo (nunca inviteUserByEmail ni enlaces mágicos), y guarda su
 * id en la invitación (invite_account_set): solo esa cuenta podrá canjearla.
 * Esa cuenta sola no entra en el panel: hace falta el código del correo, el
 * segundo factor y canjear la invitación vigente (panel_invite_claim).
 * Al revocar una invitación (y, de paso, al crear otra, por las caducadas), las
 * cuentas que el panel preparó y ya no sirven (sin canjear, sin staff y sin otra
 * invitación vigente: invite_accounts_stale) se borran con deleteUser.
 * Clave de servicio solo aquí, en el servidor, y solo después de que la base haya
 * aceptado al dueño (aal2 y activo). La clave nunca se escribe en el registro.
 */
import { createClient } from '@supabase/supabase-js';

// No está el paquete server-only: el mismo cerrojo a mano. En el navegador, ni cargar.
if (typeof window !== 'undefined') throw new Error('provision.ts: solo en el servidor');

export type Provision = 'ok' | 'sin_clave' | 'error';

function service() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const why = (e: unknown) => (e && typeof e === 'object' && ('code' in e || 'status' in e)
  ? String((e as { code?: string }).code ?? (e as { status?: number }).status ?? 'error')
  : e instanceof Error ? e.name : 'error');

/** Prepara la cuenta de la invitación (con el correo que guardó la base) y la ata a ella. */
export async function prepareInviteAccount(inviteId: string, email: string): Promise<Provision> {
  const db = service();
  if (!db) return 'sin_clave';
  try {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    const exists = !!error && (error.code === 'email_exists' || (error.status === 422 && /already/i.test(error.message)));
    if (error && !exists) {
      console.error('panel: cuenta de acceso de la invitación', why(error));
      return 'error';
    }
    const id = exists ? null : data.user?.id ?? null;
    const { error: bind } = await db.rpc('invite_account_set', { p_invite: inviteId, p_user: id, p_created: !!id });
    if (!bind) return 'ok';
    console.error('panel: cuenta de acceso de la invitación', bind.message === 'account_mismatch' || bind.message === 'invite_closed' ? bind.message : 'invite_account_set');
  } catch (e) {
    console.error('panel: cuenta de acceso de la invitación', why(e));
  }
  return 'error';
}

/** Borra las cuentas preparadas para invitaciones revocadas o caducadas que ya no sirven. Devuelve cuántas. */
export async function removeStaleInviteAccounts(): Promise<number> {
  const db = service();
  if (!db) return 0;
  let n = 0;
  try {
    const { data, error } = await db.rpc('invite_accounts_stale');
    if (error) {
      console.error('panel: cuentas de invitaciones', 'invite_accounts_stale');
      return 0;
    }
    for (const id of (Array.isArray(data) ? data : []) as string[]) {
      const { error: del } = await db.auth.admin.deleteUser(id);
      if (del) console.error('panel: borrar la cuenta de una invitación', why(del));
      else n++;
    }
  } catch (e) {
    console.error('panel: cuentas de invitaciones', why(e));
  }
  return n;
}
