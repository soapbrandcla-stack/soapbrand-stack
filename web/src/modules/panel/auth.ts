/*
 * Quién está dentro del panel. Roles (diseño «Ajustes y equipo»):
 *   dueño  → todo, finanzas y ajustes
 *   tienda → pedidos, market, clientes, customs, contenido
 *   taller → solo taller y fichas de producción
 * En modo demo (sin Supabase) entra un dueño de ejemplo y no se guarda nada.
 */
import { redirect } from 'next/navigation';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';

export type Role = 'dueno' | 'tienda' | 'taller';
export type Staff = { name: string; role: Role; demo: boolean };

export const ROLE_LABEL: Record<Role, string> = { dueno: 'Dueño', tienda: 'Tienda', taller: 'Taller' };

/** Secciones del menú y quién las ve (mismo reparto que las funciones admin_*). */
export type Section = 'inicio' | 'pedidos' | 'market' | 'colecciones' | 'customs' | 'clientes' | 'taller' | 'finanzas' | 'contenido' | 'ajustes';
export const ACCESS: Record<Section, Role[]> = {
  inicio: ['dueno', 'tienda', 'taller'],
  pedidos: ['dueno', 'tienda'], market: ['dueno', 'tienda'], colecciones: ['dueno', 'tienda'],
  customs: ['dueno', 'tienda'], clientes: ['dueno', 'tienda'],
  taller: ['dueno', 'tienda', 'taller'], finanzas: ['dueno'], contenido: ['dueno', 'tienda'], ajustes: ['dueno'],
};
export const canSee = (role: Role, s: Section) => ACCESS[s].includes(role);

export async function currentStaff(): Promise<Staff | null> {
  if (isDemo()) return { name: 'Albert', role: 'dueno', demo: true };
  const db = await supabaseUser();
  const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') return null;
  const { data, error } = await db.rpc('admin_whoami');
  if (error || !data) return null;
  const me = data as { name: string; role: Role };
  return { name: me.name, role: me.role, demo: false };
}

/** Para páginas: sin sesión válida al acceso; sin permiso, a inicio. */
export async function requireStaff(section: Section): Promise<Staff> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (!canSee(me.role, section)) redirect('/panel?sin-permiso=1');
  return me;
}
