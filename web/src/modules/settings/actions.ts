'use server';
/*
 * Escrituras de Ajustes y equipo (solo el dueño). Cada acción vuelve a comprobar
 * quién es (la base lo comprueba otra vez en admin_*: dueño, aal2 y activo) y usa
 * la sesión del usuario. En modo demo no se guarda nada. Sin JavaScript:
 * formularios que vuelven con ?aviso=… o ?error=… (y ?campo=… para marcar la caja).
 * Invitar no manda ningún correo (provision.ts solo prepara la cuenta de acceso,
 * y la borra si la invitación se revoca o caduca sin canjear).
 */
import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { canSee, currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { readCompany, readInvite, readSettings, ROLES } from './domain';
import { prepareInviteAccount, removeStaleInviteAccounts } from './provision';
import { SHIPPING_TAG } from './shop';

const BASE = '/panel/ajustes';
const to = (q: string, hash = '') => `${BASE}?${q}${hash}`;
const isId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** Dueño con sesión; en demo, de vuelta con el aviso (y con lo que estaba abierto, `keep`). */
async function owner(hash: string, keep = ''): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(to(`${keep}aviso=demo`, hash));
  if (!canSee(me.role, 'ajustes')) redirect('/panel?sin-permiso=1');
}

async function call<T = unknown>(fn: string, args: Record<string, unknown>, hash: string): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(to(`error=${errorCode(error.message)}`, hash));
  }
  return data as T;
}

/** «Envíos y taller»: los cuatro importes. La tienda y el checkout los usan al momento. */
export async function saveSettings(f: FormData): Promise<void> {
  await owner('#envios');
  const r = readSettings(f);
  if (!r.ok) redirect(to(`error=${r.error}&campo=${r.field}`, '#envios'));
  const d = r.data;
  await call('admin_settings_save', { p_data: {
    peninsula_cents: d.peninsulaCents, free_from_cents: d.freeFromCents, baleares_cents: d.balearesCents, workshop_rate_cents: d.workshopRateCents,
  } }, '#envios');
  updateTag(SHIPPING_TAG);
  revalidatePath('/', 'layout');
  redirect(to('aviso=ajustes_guardados', '#envios'));
}

/** Datos de empresa: solo para documentos internos; la tienda no los enseña. */
export async function saveCompany(f: FormData): Promise<void> {
  await owner('#empresa');
  const r = readCompany(f);
  if (!r.ok) redirect(to(`error=${r.error}&campo=${r.field}`, '#empresa'));
  const d = r.data;
  await call('admin_settings_company_save', { p_data: { legal_name: d.legalName, tax_id: d.taxId, address: d.address, email: d.email } }, '#empresa');
  revalidatePath(BASE);
  redirect(to('aviso=empresa_guardada', '#empresa'));
}

/** Invitar: crea la invitación pendiente y enseña el texto para pasarlo a mano. */
export async function inviteMember(f: FormData): Promise<void> {
  await owner('#invitar', 'invitar=1&');
  const r = readInvite(f);
  if (!r.ok) redirect(to(`invitar=1&error=${r.error}&campo=${r.field}`, '#invitar'));
  const inv = await call<{ id: string; email: string }>('admin_invite_create', { p_email: r.data.email, p_name: r.data.name, p_role: r.data.role }, '#invitar');
  // Con el correo que guardó la base (lower(btrim()) de Postgres), no con el de TS.
  const account = await prepareInviteAccount(inv.id, inv.email);
  // De paso, las cuentas de invitaciones caducadas que ya no sirven.
  await removeStaleInviteAccounts();
  revalidatePath(BASE);
  redirect(to(`aviso=${account === 'ok' ? 'invitacion' : 'invitacion_sin_cuenta'}&invitacion=${inv.id}`, '#invitaciones'));
}

export async function revokeInvite(f: FormData): Promise<void> {
  await owner('#invitaciones');
  const id = String(f.get('id') ?? '');
  if (!isId(id)) redirect(to('error=unknown_invite', '#invitaciones'));
  await call('admin_invite_revoke', { p_id: id }, '#invitaciones');
  // Su cuenta de acceso, si la preparó el panel y nunca se canjeó, deja de existir.
  await removeStaleInviteAccounts();
  revalidatePath(BASE);
  redirect(to('aviso=invitacion_revocada', '#invitaciones'));
}

/** Cambiar el rol de otra persona (nunca el propio ni dejar sin dueño activo: lo comprueba la base). */
export async function setMemberRole(f: FormData): Promise<void> {
  const id = String(f.get('id') ?? '');
  const hash = '#equipo';
  await owner(hash, `persona=${encodeURIComponent(id)}&`);
  const role = String(f.get('rol') ?? '');
  if (!isId(id)) redirect(to('error=unknown_member', hash));
  if (!(ROLES as string[]).includes(role)) redirect(to(`persona=${id}&error=invalid_role`, hash));
  await call('admin_team_set_role', { p_user: id, p_role: role }, hash);
  revalidatePath(BASE);
  redirect(to('aviso=rol_cambiado', hash));
}

/** Desactivar (corta el acceso aunque tenga sesión) o reactivar. */
export async function setMemberActive(f: FormData): Promise<void> {
  const id = String(f.get('id') ?? '');
  const hash = '#equipo';
  await owner(hash, `persona=${encodeURIComponent(id)}&`);
  const active = String(f.get('activo') ?? '') === '1';
  if (!isId(id)) redirect(to('error=unknown_member', hash));
  await call('admin_team_set_active', { p_user: id, p_active: active }, hash);
  revalidatePath(BASE);
  redirect(to(`aviso=${active ? 'reactivado' : 'desactivado'}`, hash));
}
