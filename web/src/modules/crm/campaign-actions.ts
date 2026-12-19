'use server';
/*
 * Correos a segmentos: guardar y borrar borradores. NO SE ENVÍA NADA (ni
 * pruebas): no hay ninguna llamada al servicio de correo. Cada acción vuelve a
 * comprobar quién es (la base lo comprueba otra vez en admin_campaign_*) y usa
 * la sesión del usuario, nunca la clave de servicio. En demo no se guarda nada.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/modules/panel/auth';
import { canSee } from '@/modules/panel/roles';
import { supabaseUser } from '@/lib/supabase-server';
import { readCampaign, segmentOf } from './campaign';
import { errorCode } from './errors';

const BASE = '/panel/clientes/correo';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const join = (back: string, q: string) => `${back}${back.includes('?') ? '&' : '?'}${q}`;

/** A dónde volver: el borrador abierto, el segmento elegido o la pantalla vacía. Nunca una URL de fuera. */
function backOf(f: FormData): string {
  const id = String(f.get('id') ?? '');
  if (UUID.test(id)) return `${BASE}?borrador=${id}`;
  const seg = segmentOf(String(f.get('segmento') ?? ''));
  return seg ? `${BASE}?segmento=${seg}` : BASE;
}

async function writer(back: string, demoAviso = 'demo'): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, `aviso=${demoAviso}`));
  if (!canSee(me.role, 'clientes')) redirect(join(back, 'error=forbidden'));
}

async function call(fn: string, args: Record<string, unknown>, back: string): Promise<unknown> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(join(back, `error=${errorCode(error.message)}`));
  }
  return data;
}

/** «Guardar borrador» (y «Enviarme una prueba», que solo avisa: en demo, y fuera de demo ni se enseña). */
export async function saveCampaign(f: FormData): Promise<void> {
  const back = backOf(f);
  if (f.get('intencion') === 'prueba') {
    await writer(back, 'prueba_demo');
    redirect(join(back, 'aviso=envio_desactivado'));
  }
  await writer(back);
  const r = readCampaign(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  const raw = String(f.get('id') ?? '');
  const id = UUID.test(raw) ? raw : null;
  const saved = await call('admin_campaign_save', { p_id: id, p_data: r.data }, back);
  revalidatePath(BASE);
  redirect(`${BASE}?borrador=${String(saved ?? id)}&aviso=campana_guardada`);
}

export async function deleteCampaign(f: FormData): Promise<void> {
  const seg = segmentOf(String(f.get('segmento') ?? ''));
  const back = seg ? `${BASE}?segmento=${seg}` : BASE;
  await writer(back);
  const id = String(f.get('id') ?? '');
  if (!UUID.test(id)) redirect(join(back, 'error=unknown_campaign'));
  await call('admin_campaign_delete', { p_id: id }, back);
  revalidatePath(BASE);
  redirect(join(back, 'aviso=campana_borrada'));
}
