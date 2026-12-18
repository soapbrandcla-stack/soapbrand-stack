'use server';
/*
 * Escrituras del Taller. Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_*: dueño o taller, con segundo factor) y usa la
 * sesión del usuario, nunca la clave de servicio. En modo demo no se guarda nada.
 * Sin JavaScript: formularios normales que vuelven con ?aviso=… o ?error=….
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { canWriteWorkshop, PHASES, type Phase } from './domain';
import { readAdjust, readMaterial, readTimeLog, readWorkOrder } from './forms';
import { UUID_RE } from './source';

const SEGMENT = /^[0-9a-z-]{1,40}$/;
const join = (back: string, q: string, anchor = '') => `${back}${back.includes('?') ? '&' : '?'}${q}${anchor}`;

/** A dónde volver. Solo rutas del Taller, nunca una URL de fuera. */
function backOf(f: FormData): string {
  const v = String(f.get('volver') ?? '');
  if (v === 'fichar') return '/panel/taller/fichar';
  if (v === 'nueva') return '/panel/taller/orden/nueva';
  const [kind, id = ''] = v.split(':');
  if (kind === 'orden' && SEGMENT.test(id)) return `/panel/taller/orden/${id}`;
  if (kind === 'material' && SEGMENT.test(id)) return `/panel/taller/material/${id}`;
  return '/panel/taller';
}

async function writer(back: string, anchor = ''): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, 'aviso=demo', anchor));
  if (!canWriteWorkshop(me.role)) redirect(join(back, 'error=forbidden', anchor));
}

async function call(fn: string, args: Record<string, unknown>, back: string, anchor = ''): Promise<unknown> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(join(back, `error=${errorCode(error.message)}`, anchor));
  }
  return data;
}

function done(back: string, aviso: string, anchor = ''): never {
  revalidatePath('/panel/taller', 'layout');
  revalidatePath('/panel');
  redirect(join(back, `aviso=${aviso}`, anchor));
}

const idOf = (f: FormData, back: string, error: string, anchor = '') => {
  const id = String(f.get('id') ?? '');
  if (!UUID_RE.test(id)) redirect(join(back, `error=${error}`, anchor));
  return id;
};

/** Abrir una orden (sin id, con el origen) o editarla (título, cantidad, fecha, horas, a quién va y notas). */
export async function saveWorkOrder(f: FormData): Promise<void> {
  const raw = String(f.get('id') ?? '');
  const creating = !raw;
  const back = creating ? '/panel/taller/orden/nueva' : backOf(f);
  await writer(back, creating ? '' : '#editar');
  if (!creating && !UUID_RE.test(raw)) redirect(join(back, 'error=unknown_work_order', '#editar'));
  const r = creating ? readWorkOrder(f, true) : readWorkOrder(f, false);
  if (!r.ok) redirect(join(back, `error=${r.error}`, creating ? '' : '#editar'));
  const saved = (await call('admin_work_order_save', { p_id: creating ? null : raw, p_data: r.data }, back, creating ? '' : '#editar')) as { id: string };
  if (creating) done(`/panel/taller/orden/${saved.id}`, 'orden_creada');
  done(back, 'guardado', '#editar');
}

/** «Pasar a…» (tablero, ficha y móvil; sin arrastre). */
export async function moveWorkOrder(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const id = idOf(f, back, 'unknown_work_order');
  const phase = String(f.get('fase') ?? '') as Phase;
  if (!PHASES.includes(phase)) redirect(join(back, 'error=invalid_phase'));
  await call('admin_work_order_move', { p_id: id, p_phase: phase }, back);
  done(back, phase === 'hecho' ? 'orden_hecha' : 'fase');
}

const TIME_AVISO = { start: 'fichaje_empezado', stop: 'fichaje_terminado', add: 'fichaje_apuntado' } as const;

/** Fichar con la sesión de quien pulsa: empezar, terminar o apuntar minutos a mano. */
export async function logTime(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back, '#fichaje');
  const id = idOf(f, back, 'unknown_work_order', '#fichaje');
  const r = readTimeLog(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`, '#fichaje'));
  const { action, minutes, note, started_at } = r.data;
  await call('admin_time_log', { p_order: id, p_action: action, p_minutes: minutes, p_note: note, p_started: started_at }, back, '#fichaje');
  done(back, TIME_AVISO[action], '#fichaje');
}

/** Alta de un material (con su stock de partida) o edición de su ficha. */
export async function saveMaterial(f: FormData): Promise<void> {
  const raw = String(f.get('id') ?? '');
  const creating = !raw;
  const back = backOf(f);
  const anchor = creating ? '#materiales' : '#ficha';
  await writer(back, anchor);
  if (!creating && !UUID_RE.test(raw)) redirect(join(back, 'error=unknown_material', anchor));
  const r = readMaterial(f, creating);
  if (!r.ok) redirect(join(back, `error=${r.error}`, anchor));
  await call('admin_material_save', { p_id: creating ? null : raw, p_data: r.data }, back, anchor);
  done(back, creating ? 'material_creado' : 'guardado', anchor);
}

/** Ajuste de stock de un material: suma, resta o deja en un valor, con motivo. */
export async function adjustMaterial(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back, '#ajustar');
  const id = idOf(f, back, 'unknown_material', '#ajustar');
  const r = readAdjust(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`, '#ajustar'));
  await call('admin_material_adjust', { p_id: id, p_mode: r.data.mode, p_value: r.data.value, p_reason: r.data.reason }, back, '#ajustar');
  done(back, 'stock_material', '#ajustar');
}
