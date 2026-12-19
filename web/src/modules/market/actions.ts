'use server';
/*
 * Escrituras del Market. Cada acción vuelve a comprobar quién es (la base lo
 * comprueba otra vez en admin_*) y usa la sesión del usuario, nunca la clave
 * de servicio. En modo demo no se guarda ni se sube nada.
 */
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorCode } from '@/modules/crm/errors';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
import { canWriteMarket } from './domain';
import { readAdjust, readPiece, readVariant } from './forms';
import { BUCKET, MAX_IMAGE_BYTES, moveImage, removeProductImage, uploadProductImage } from './images';
import { SLUG_RE } from './source';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const join = (back: string, q: string) => `${back.replace(/#.*$/, '')}${back.includes('?') ? '&' : '?'}${q}`;

/** A dónde volver: la ficha (/panel/market/<slug>), «nueva» o la lista. Nunca una URL de fuera. */
function backOf(f: FormData): string {
  const slug = String(f.get('volver') ?? '');
  if (slug === 'lista') return '/panel/market';
  if (slug === 'nueva') return '/panel/market/nueva';
  return SLUG_RE.test(slug) && slug.length <= 80 ? `/panel/market/${slug}` : '/panel/market';
}

async function writer(back: string): Promise<void> {
  const me = await currentStaff();
  if (!me) redirect('/panel/acceso');
  if (me.demo) redirect(join(back, 'aviso=demo'));
  if (!canWriteMarket(me.role)) redirect(join(back, 'error=forbidden'));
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

/** Vuelve con el aviso. Las acciones de fotos vuelven a la tarjeta «Fotos» (#fotos), no al principio de la ficha. */
function done(back: string, aviso: string, anchor: '' | '#fotos' = ''): never {
  revalidatePath('/panel/market');
  revalidatePath(back);
  // La tienda lee el catálogo en cada petición (force-dynamic): no hay caché que invalidar.
  redirect(join(back, `aviso=${aviso}`) + anchor);
}

const productId = (f: FormData, back: string) => {
  const id = String(f.get('id') ?? '');
  if (!UUID.test(id)) redirect(join(back, 'error=unknown_product'));
  return id;
};

/** Ficha y coste: «Guardar borrador» (no cambia el estado) o «Publicar cambios» (guarda y publica). */
export async function savePiece(f: FormData): Promise<void> {
  const id = String(f.get('id') ?? '');
  const creating = !id;
  let back = creating ? '/panel/market/nueva' : backOf(f);
  await writer(back);
  if (!creating && !UUID.test(id)) redirect(join(back, 'error=unknown_product'));
  const r = readPiece(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  const saved = (await call('admin_product_save', { p_id: creating ? null : id, p_data: r.data }, back)) as { id: string; slug: string };
  back = `/panel/market/${saved.slug}`;
  if (f.get('intencion') === 'publicar') {
    await call('admin_product_publish', { p_id: saved.id }, back);
    done(back, 'publicado');
  }
  done(back, creating ? 'creada' : 'guardado');
}

export async function unpublishPiece(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  await call('admin_product_unpublish', { p_id: productId(f, back) }, back);
  done(back, 'despublicado');
}

/** Alta o edición de una talla. Las claves de opción las manda la ficha (las del soporte); la base las vuelve a comprobar. */
export async function saveVariant(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const product = productId(f, back);
  const variant = String(f.get('talla_id') ?? '');
  if (variant && !UUID.test(variant)) redirect(join(back, 'error=unknown_variant'));
  const keys = String(f.get('claves') ?? '').split(',').filter((k) => /^[a-z]{1,20}$/.test(k)).slice(0, 4);
  const r = readVariant(f, keys, !variant);
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  await call('admin_variant_save', { p_product: product, p_id: variant || null, p_data: r.data }, back);
  done(back, variant ? 'talla' : 'talla_nueva');
}

export async function adjustStock(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const r = readAdjust(f);
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  if (!UUID.test(r.data.variant)) redirect(join(back, 'error=unknown_variant'));
  await call('admin_stock_adjust', { p_variant: r.data.variant, p_mode: r.data.mode, p_value: r.data.value, p_reason: r.data.reason }, back);
  done(back, 'stock');
}

const rpcOf = async () => {
  const db = await supabaseUser();
  return {
    storage: db.storage.from(BUCKET),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await db.rpc(fn, args);
      return { data, error: error ? { message: error.message } : null };
    },
  };
};

/** Sube una foto (recodificada en el servidor, sin metadatos) con la sesión del usuario (las políticas del bucket solo dejan al equipo con rol dueño o tienda). */
export async function uploadImage(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const product = productId(f, back);
  const file = f.get('foto');
  if (!(file instanceof File) || file.size === 0) redirect(join(back, 'error=image_missing'));
  // Antes de leerla entera: si pesa de más, fuera (el mismo límite lo vuelve a mirar uploadProductImage).
  if ((file as File).size > MAX_IMAGE_BYTES) redirect(join(back, 'error=image_too_big'));
  const { storage, rpc } = await rpcOf();
  const r = await uploadProductImage({
    productId: product, bytes: new Uint8Array(await (file as File).arrayBuffer()), alt: String(f.get('alt') ?? ''),
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, storage, rpc, uuid: randomUUID,
  });
  if (!r.ok) {
    console.error('panel: subir foto', r.error);
    redirect(join(back, `error=${r.error}`));
  }
  done(back, 'foto', '#fotos');
}

export async function removeImage(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const { storage, rpc } = await rpcOf();
  const r = await removeProductImage({ id: String(f.get('foto_id') ?? ''), supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, storage, rpc });
  if (!r.ok) redirect(join(back, `error=${r.error}`));
  done(back, r.fileRemoved ? 'foto_quitada' : 'foto_quitada_sin_archivo', '#fotos');
}

/** «Mover antes» / «Mover después» una foto: el orden completo que se vio en la ficha, con esa foto movida un puesto. */
export async function moveImageAction(f: FormData): Promise<void> {
  const back = backOf(f);
  await writer(back);
  const product = productId(f, back);
  const ids = String(f.get('orden') ?? '').split(',').filter((x) => UUID.test(x)).slice(0, 12);
  const next = moveImage(ids, String(f.get('foto_id') ?? ''), f.get('mover') === 'bajar' ? 'down' : 'up');
  if (!next) redirect(join(back, 'error=invalid_order'));
  await call('admin_product_image_reorder', { p_product: product, p_ids: next }, back);
  done(back, 'orden', '#fotos');
}
