'use server';
/*
 * Escrituras de Colecciones y drops. Cada acción vuelve a comprobar quién es
 * (la base lo comprueba otra vez en admin_*) y usa la sesión del usuario, nunca
 * la clave de servicio. En modo demo no se guarda nada (y no hay llaves).
 * El aviso a la lista de espera NO se envía: se guarda el borrador.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { canWriteDrops } from './domain';
import { generateBatch } from './flows';
import { readBatch, readDrop, readNotice } from './forms';
import { readSecret } from './secure';
import { DROP_SLUG_RE } from './source';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const join = (back: string, q: string, anchor = '') => `${back}${back.includes('?') ? '&' : '?'}${q}${anchor}`;

/** A dónde volver: la ficha (/panel/colecciones/<slug>), «nueva» o la lista. Nunca una URL de fuera. */
function backOf(f: FormData): string {
  const v = String(f.get('volver') ?? '');
  if (v === 'nueva') return '/panel/colecciones/nueva';
  if (v === 'lista') return '/panel/colecciones';
  return DROP_SLUG_RE.test(v) && v.length <= 60 ? `/panel/colecciones/${v}` : '/panel/colecciones';
}

async function writer(back: string, anchor = ''): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, 'aviso=demo', anchor));
  if (!canWriteDrops(me.role)) redirect(join(back, 'error=forbidden', anchor));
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
  revalidatePath('/panel/colecciones');
  revalidatePath(back);
  redirect(join(back, `aviso=${aviso}`, anchor));
}

const dropId = (f: FormData, back: string, anchor = '') => {
  const id = String(f.get('id') ?? '');
  if (!UUID.test(id)) redirect(join(back, 'error=unknown_drop', anchor));
  return id;
};

/** Alta (sin id) o edición de la ficha y las fechas. */
export async function saveDrop(f: FormData): Promise<void> {
  const id = String(f.get('id') ?? '');
  const creating = !id;
  let back = creating ? '/panel/colecciones/nueva' : backOf(f);
  await writer(back, '#fechas');
  if (!creating && !UUID.test(id)) redirect(join(back, 'error=unknown_drop', '#fechas'));
  const r = readDrop(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`, '#fechas'));
  const saved = (await call('admin_drop_save', { p_id: creating ? null : id, p_data: r.data }, back, '#fechas')) as { id: string; slug: string };
  back = `/panel/colecciones/${saved.slug}`;
  done(back, creating ? 'drop_creado' : 'drop_guardado', creating ? '' : '#fechas');
}

export async function archiveDrop(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  await call('admin_drop_archive', { p_id: dropId(f, back) }, back);
  done(back, 'archivado');
}

export async function revokeBatch(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back, '#llaves');
  const batch = String(f.get('lote') ?? '');
  if (!UUID.test(batch)) redirect(join(back, 'error=unknown_batch', '#llaves'));
  // Revocar no tiene vuelta atrás: casilla de confirmación obligatoria (sin JS).
  if (f.get('confirmar') !== '1') redirect(join(back, 'error=confirmar_revocar', '#llaves'));
  await call('admin_drop_key_batch_revoke', { p_batch: batch }, back, '#llaves');
  done(back, 'lote_revocado', '#llaves');
}

/** Guarda el borrador del aviso. «Programar» guarda también la fecha prevista; nada se envía. */
export async function saveNotice(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back, '#aviso');
  const id = dropId(f, back, '#aviso');
  if (f.get('intencion') === 'prueba') redirect(join(back, 'aviso=prueba_no_enviada', '#aviso'));
  const r = readNotice(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`, '#aviso'));
  await call('admin_drop_notice_save', { p_drop: id, p_subject: r.data.subject, p_scheduled_for: r.data.scheduled_for }, back, '#aviso');
  done(back, r.data.scheduled_for ? 'aviso_programado' : 'aviso_guardado', '#aviso');
}

/** Quitar a alguien de la lista de espera de un drop (lo pide por correo, por teléfono…). Queda en el registro y en el CRM. */
export async function removeFromWaitlist(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back, '#quitar');
  const id = dropId(f, back, '#quitar');
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 254);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect(join(back, 'error=invalid_email', '#quitar'));
  if (f.get('confirmar') !== '1') redirect(join(back, 'error=confirmar_quitar', '#quitar'));
  await call('admin_waitlist_remove', { p_drop: id, p_email: email }, back, '#quitar');
  done(back, 'quitado_lista', '#quitar');
}

export type KeysState = { codes?: string[]; batch?: string; error?: string; demo?: boolean } | null;

/**
 * Genera un lote y devuelve los códigos EN ESTA RESPUESTA, una sola vez: los
 * genera el servidor (crypto de Node), a la base solo le llega su HMAC con
 * DROP_KEY_SECRET y no se guardan en ningún sitio ni van en la URL.
 */
export async function generateKeys(_prev: KeysState, f: FormData): Promise<KeysState> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) return { demo: true };
  if (!canWriteDrops(me.role)) return { error: 'forbidden' };
  const id = String(f.get('id') ?? '');
  if (!UUID.test(id)) return { error: 'unknown_drop' };
  const r = readBatch(f);
  if (!r.ok) return { error: r.error };
  const db = await supabaseUser();
  const out = await generateBatch(id, r.data, {
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, args);
      if (error) {
        console.error(`panel: ${fn}`, error.message);
        throw new Error(error.message);
      }
      return data;
    },
    keySecret: readSecret(process.env.DROP_KEY_SECRET),
  });
  if (!out.ok) return { error: out.error };
  revalidatePath(backOf(f));
  return { codes: out.codes, batch: out.batch };
}
