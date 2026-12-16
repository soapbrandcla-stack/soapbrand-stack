/*
 * Quién está dentro del panel (la matriz de roles vive en ./roles.ts).
 * En modo demo (sin Supabase) entra un dueño de ejemplo y no se guarda nada.
 */
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { canSee, type Role, type Section } from './roles';

export { ACCESS, canSee, ROLE_LABEL, type Role, type Section } from './roles';

export type Staff = { name: string; role: Role; demo: boolean };

/** Quién es, una vez por petición (layout, página y acciones comparten la respuesta). */
export const currentStaff = cache(async (): Promise<Staff | null> => {
  if (isDemo()) return { name: 'Albert', role: 'dueno', demo: true };
  const db = await supabaseUser();
  const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') return null;
  const { data, error } = await db.rpc('admin_whoami');
  if (error || !data) return null;
  const me = data as { name: string; role: Role };
  return { name: me.name, role: me.role, demo: false };
});

/** Para páginas: sin sesión válida al acceso; sin permiso, a inicio. */
export async function requireStaff(section: Section): Promise<Staff> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (!canSee(me.role, section)) redirect('/panel?sin-permiso=1');
  return me;
}
