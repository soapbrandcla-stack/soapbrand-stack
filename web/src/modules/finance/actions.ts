'use server';
/*
 * Escrituras de Finanzas: gastos (alta, edición y borrado). Cada acción vuelve a
 * comprobar quién es (la base lo comprueba otra vez en admin_*: solo el dueño,
 * con segundo factor) y usa la sesión del usuario, nunca la clave de servicio.
 * En modo demo no se guarda nada. Sin JavaScript: formularios que vuelven con ?aviso=… o ?error=….
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { canSee, currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { readExpense } from './forms';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A dónde volver: la lista de gastos con su periodo (solo valores con forma de serlo). */
function backOf(f: FormData): string {
  const periodo = String(f.get('periodo') ?? '');
  const ref = String(f.get('ref') ?? '');
  const q = new URLSearchParams();
  if (/^(mes|trimestre|anio)$/.test(periodo)) q.set('periodo', periodo);
  if (/^\d{4}-\d{2}$/.test(ref)) q.set('ref', ref);
  const s = q.toString();
  return `/panel/finanzas/gastos${s ? `?${s}` : ''}`;
}
const join = (back: string, q: string, anchor = '') => `${back}${back.includes('?') ? '&' : '?'}${q}${anchor}`;

async function owner(back: string, anchor: string): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, 'aviso=demo', anchor));
  if (!canSee(me.role, 'finanzas')) redirect('/panel?sin-permiso=1');
}

async function call(fn: string, args: Record<string, unknown>, back: string, anchor: string): Promise<void> {
  const db = await supabaseUser();
  const { error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(join(back, `error=${errorCode(error.message)}`, anchor));
  }
}

function done(back: string, aviso: string, anchor: string): never {
  revalidatePath('/panel/finanzas', 'layout');
  revalidatePath('/panel');
  redirect(join(back, `aviso=${aviso}`, anchor));
}

/** Alta (sin id) o edición de un gasto. */
export async function saveExpense(f: FormData): Promise<void> {
  const back = backOf(f);
  const raw = String(f.get('id') ?? '');
  const anchor = '#gasto';
  await owner(raw ? join(back, `editar=${encodeURIComponent(raw)}`) : back, anchor);
  if (raw && !UUID.test(raw)) redirect(join(back, 'error=unknown_expense', anchor));
  const r = readExpense(f);
  const here = raw ? join(back, `editar=${raw}`) : back;
  if (!r.ok) redirect(join(here, `error=${r.error}`, anchor));
  await call('admin_expense_save', { p_id: raw || null, p_data: r.data }, here, anchor);
  done(back, raw ? 'gasto_guardado' : 'gasto_creado', '#gastos');
}

/** Borrar un gasto (con casilla de confirmación). */
export async function deleteExpense(f: FormData): Promise<void> {
  const back = backOf(f);
  const id = String(f.get('id') ?? '');
  const here = join(back, `editar=${encodeURIComponent(id)}`);
  await owner(here, '#borrar');
  if (!UUID.test(id)) redirect(join(back, 'error=unknown_expense', '#gastos'));
  if (f.get('confirmar') !== 'on') redirect(join(here, 'error=confirmar_borrar_gasto', '#borrar'));
  await call('admin_expense_delete', { p_id: id }, here, '#borrar');
  done(back, 'gasto_borrado', '#gastos');
}
