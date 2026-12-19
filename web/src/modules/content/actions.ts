'use server';
/*
 * Escrituras de Contenido web: guardar el borrador de una sección (y, con
 * «Publicar cambios», guardar lo escrito y publicarla), publicar desde la vista
 * previa y «Volver a esta versión». Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_content_*: dueño o tienda, con segundo factor) y
 * usa la sesión del usuario, nunca la clave de servicio. En modo demo no se
 * guarda nada. Sin JavaScript: formularios que vuelven con ?aviso=… o ?error=….
 */
import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { canSee, currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { parseSection, type ContentSection } from './domain';
import { planSave } from './forms';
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

async function call<T = unknown>(fn: string, args: Record<string, unknown>, fail: (code: string) => string): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`panel: ${fn}`, error.message);
    redirect(fail(errorCode(error.message)));
  }
  return data as T;
}

function refreshShop(): void {
  updateTag(SITE_TEXTS_TAG);
  revalidatePath('/', 'layout');
}

/**
 * El formulario de una sección. «Guardar borrador»: guarda como borrador los
 * campos que has cambiado; la web no cambia. «Publicar cambios» (accion=publicar,
 * el botón de la cabecera, que pertenece a este formulario): guarda lo escrito y
 * publica la sección, todo en una transacción. Nunca pisa el borrador de otra
 * persona: si alguien cambió un campo mientras lo editabas, no se guarda nada.
 */
export async function saveContent(f: FormData): Promise<void> {
  const s = parseSection(String(f.get('seccion') ?? ''));
  const publish = String(f.get('accion') ?? '') === 'publicar';
  await staff(`/panel/contenido?seccion=${s.id}`);
  const plan = planSave(f, s, await contentRows());
  if (!plan.ok) redirect(back(s, `error=${plan.error}&campo=${encodeURIComponent(plan.key)}`) + anchorOf(plan.key));
  if (!plan.items.length && !publish) redirect(back(s, 'aviso=sin_cambios'));
  const r = await call<{ saved: number; published: number }>('admin_content_save_section',
    { p_section: s.id, p_items: plan.items, p_publish: publish }, (code) => back(s, `error=${code}`));
  revalidatePath('/panel/contenido', 'layout');
  if (!publish) redirect(back(s, 'aviso=borrador_guardado'));
  if (!r.published) redirect(back(s, 'aviso=ya_publicado'));
  refreshShop();
  redirect(back(s, 'aviso=contenido_publicado'));
}

/** Publica todos los borradores de la sección y refresca la tienda (desde la vista previa, que enseña los borradores). */
export async function publishContent(f: FormData): Promise<void> {
  const s = parseSection(String(f.get('seccion') ?? ''));
  const from = String(f.get('desde') ?? '') === 'vista-previa' ? '/panel/contenido/vista-previa' : '/panel/contenido';
  await staff(`${from}?seccion=${s.id}`);
  await call('admin_content_publish', { p_section: s.id }, (code) => back(s, `error=${code}`, from));
  refreshShop();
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
