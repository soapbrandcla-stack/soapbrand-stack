/*
 * Textos de la tienda (Server Components y acciones): lo publicado desde el
 * panel encima de los textos del código. Lee en el servidor con la clave
 * pública (rol anon) la función site_texts_published, que solo devuelve clave →
 * texto publicado. Caché de Next con la etiqueta SITE_TEXTS_TAG (la acción
 * «Publicar cambios» la invalida) y, por si acaso, 5 minutos.
 * Sin Supabase (demo), si tarda más de 0,7 s o si falla, los textos del código:
 * la tienda no cambia de aspecto ni se queda esperando. Un fallo no se guarda en
 * la caché, así que tras un fallo se deja de preguntar durante un minuto
 * (cortacircuitos): con Supabase caído, solo una petición de cada minuto espera.
 */
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { breaker } from './breaker';
import { mergeTexts, type SiteTexts } from './domain';

export const SITE_TEXTS_TAG = 'site-texts';
const TIMEOUT_MS = 700;
const down = breaker(60_000);

async function fetchPublished(): Promise<Record<string, unknown>> {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('site_texts_published').abortSignal(AbortSignal.timeout(TIMEOUT_MS));
  if (error) throw new Error(error.message);
  return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

const published = unstable_cache(fetchPublished, ['site-texts-v1'], { tags: [SITE_TEXTS_TAG], revalidate: 300 });

/** Una vez por petición aunque la pidan varias partes de la página. */
export const siteTexts = cache(async (): Promise<SiteTexts> => {
  if (isDemo() || down.isOpen()) return mergeTexts(null);
  try {
    return mergeTexts(await published());
  } catch (e) {
    down.trip();
    console.error('tienda: textos de la web', e instanceof Error ? e.message : 'error');
    return mergeTexts(null);
  }
});
