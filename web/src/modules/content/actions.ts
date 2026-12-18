'use server';
/*
 * Escrituras de Contenido web: guardar el borrador de una sección, publicarla y
 * «Volver a esta versión». Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_content_*: dueño o tienda, con segundo factor) y
 * usa la sesión del usuario, nunca la clave de servicio. En modo demo no se
 * guarda nada. Sin JavaScript: formularios que vuelven con ?aviso=… o ?error=….
 */
import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { canSee, currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { parseSection, sectionView, type ContentSection } from './domain';
import { readSection } from './forms';
import { SITE_TEXTS_TAG } from './site';
import { contentRows } from './source';

const back = (s: ContentSection, q: string, base = '/panel/contenido') => `${base}?seccion=${s.id}&${q}`;
const anchorOf = (key: string) => `#campo-${key.replace('.', '-')}`;

async function staff(here: string): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(here.replace('?', '?aviso=demo&'));
  if (!canSee(me.role, 'contenido')) redirect('/panel?sin-permiso=1');
}

async function call(fn: string, args: Record<string, unknown>, fail: (code: string) => string): Promise<void> {
  const db = await supabaseUser();
  const { error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(fail(errorCode(error.message)));
  }
}

/** Guarda como borrador los campos de la sección que han cambiado. La web no cambia. */
export async function saveContent(f: FormData): Promise<void> {
  const s = parseSection(String(f.get('seccion') ?? ''));
  await staff(`/panel/contenido?seccion=${s.id}`);
  const r = readSection(f, s);
  if (!r.ok) redirect(back(s, `error=${r.error}&campo=${encodeURIComponent(r.key)}`) + anchorOf(r.key));
  const current = new Map(sectionView(s, await contentRows()).fields.map((x) => [x.key, x.value]));
  const changed = r.data.filter((x) => current.get(x.key) !== x.value);
  if (!changed.length) redirect(back(s, 'aviso=sin_cambios'));
  for (const x of changed) {
    await call('admin_content_save', { p_key: x.key, p_value: x.value },
      (code) => back(s, `error=${code}&campo=${encodeURIComponent(x.key)}`) + anchorOf(x.key));
  }
  revalidatePath('/panel/contenido', 'layout');
  redirect(back(s, 'aviso=borrador_guardado'));
}

/** Publica todos los borradores de la sección y refresca la tienda. */
export async function publishContent(f: FormData): Promise<void> {
  const s = parseSection(String(f.get('seccion') ?? ''));
  const from = String(f.get('desde') ?? '') === 'vista-previa' ? '/panel/contenido/vista-previa' : '/panel/contenido';
  await staff(`${from}?seccion=${s.id}`);
  await call('admin_content_publish', { p_section: s.id }, (code) => back(s, `error=${code}`, from));
  updateTag(SITE_TEXTS_TAG);
  revalidatePath('/', 'layout');
  redirect(back(s, 'aviso=contenido_publicado', from));
}

/** «Volver a esta versión»: aquel texto pasa a ser el borrador del campo. */
export async function revertContent(f: FormData): Promise<void> {
  const s = parseSection(String(f.get('seccion') ?? ''));
  const entry = String(f.get('version') ?? '');
  const hist = '/panel/contenido/historial';
  await staff(`${hist}?seccion=${s.id}`);
  if (!/^\d{1,18}$/.test(entry)) redirect(back(s, 'error=unknown_version', hist));
  await call('admin_content_revert', { p_entry: Number(entry) }, (code) => back(s, `error=${code}`, hist));
  revalidatePath('/panel/contenido', 'layout');
  redirect(back(s, 'aviso=version_borrador'));
}
