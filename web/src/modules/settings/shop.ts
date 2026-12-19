/*
 * Tarifas de envío para la tienda (Server Components): las de Ajustes encima de
 * las de siempre. Lee en el servidor con la clave pública (rol anon) la función
 * shipping_rates_public, que solo devuelve los tres importes de envío. Caché de
 * Next con la etiqueta SHIPPING_TAG (guardar en Ajustes la invalida) y, por si
 * acaso, 5 minutos. Sin Supabase (demo), si tarda más de 0,7 s o si falla, las
 * de siempre (SHIPPING_RATES) y un minuto sin preguntar (cortacircuitos).
 * Solo sirve para ENSEÑAR el envío: lo que se cobra lo calcula la base al crear
 * el pedido (private.shipping_cents, que lee lo mismo).
 */
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { SHIPPING_RATES, type ShippingRates } from '@/modules/checkout/quote';
import { breaker } from '@/modules/content/breaker';
import { rateTable, ratesFromPublic } from './domain';

export const SHIPPING_TAG = 'shipping-rates';
const TIMEOUT_MS = 700;
const down = breaker(60_000);

async function fetchRates(): Promise<unknown> {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('shipping_rates_public').abortSignal(AbortSignal.timeout(TIMEOUT_MS));
  if (error) throw new Error(error.message);
  return data;
}

const published = unstable_cache(fetchRates, ['shipping-rates-v1'], { tags: [SHIPPING_TAG], revalidate: 300 });

/** Una vez por petición aunque la pidan varias partes de la página. */
export const shopShipping = cache(async (): Promise<ShippingRates> => {
  if (isDemo() || down.isOpen()) return SHIPPING_RATES;
  try {
    return rateTable(ratesFromPublic(await published()));
  } catch (e) {
    down.trip();
    console.error('tienda: tarifas de envío', e instanceof Error ? e.message : 'error');
    return SHIPPING_RATES;
  }
});
