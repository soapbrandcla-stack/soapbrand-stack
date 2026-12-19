/*
 * Cuenta de acceso de una persona invitada (Supabase Auth). El acceso del panel
 * no crea usuarios (signInWithOtp con shouldCreateUser: false y altas cerradas
 * en Supabase), así que, tras crear la invitación, el servidor prepara la cuenta
 * con la API de administración: createUser con el correo ya confirmado, que NO
 * manda ningún correo (nunca inviteUserByEmail ni enlaces mágicos). Esa cuenta
 * sola no entra en el panel: hace falta el código del correo, el segundo factor
 * y canjear la invitación vigente (panel_invite_claim). Clave de servicio solo
 * aquí, en el servidor, y solo después de que la base haya aceptado la
 * invitación (dueño, aal2 y activo). La clave nunca se escribe en el registro.
 */
import { createClient } from '@supabase/supabase-js';

export type Provision = 'ok' | 'sin_clave' | 'error';

export async function ensureAuthUser(email: string): Promise<Provision> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return 'sin_clave';
  try {
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
    const { error } = await admin.createUser({ email, email_confirm: true });
    if (!error || error.code === 'email_exists' || (error.status === 422 && /already/i.test(error.message))) return 'ok';
    console.error('panel: cuenta de acceso de la invitación', error.code ?? error.status ?? 'error');
  } catch (e) {
    console.error('panel: cuenta de acceso de la invitación', e instanceof Error ? e.name : 'error');
  }
  return 'error';
}
