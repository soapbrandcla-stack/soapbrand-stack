/*
 * Lecturas del Market: Supabase (sesión del usuario y funciones admin_market /
 * admin_product) o, en modo demo, las piezas de ejemplo del diseño.
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { demoMarket, demoPiece } from './demo';
import type { MarketList, PieceForm } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Una consulta por petición aunque la pidan Inicio y la página (React.cache).
export const listMarket = cache(async (): Promise<MarketList> => (isDemo() ? demoMarket() : rpc<MarketList>('admin_market')));

/** Ficha por slug (null si no existe); con null, las listas para «Nueva pieza». */
export async function getPiece(slug: string | null): Promise<PieceForm | null> {
  if (slug !== null && (!SLUG_RE.test(slug) || slug.length > 80)) return null;
  if (isDemo()) return demoPiece(slug);
  return rpc<PieceForm | null>('admin_product', { p_slug: slug });
}
