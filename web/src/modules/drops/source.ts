/*
 * Lecturas de Colecciones y drops: Supabase (sesión del usuario y funciones
 * admin_drops / admin_drop / admin_waitlist_export) o, en modo demo, los drops
 * de ejemplo del diseño.
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { DEMO_NOW, demoDrop, demoDrops } from './demo';
import type { DropDetail, DropsList } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** Fecha con la que se elige el próximo drop: la de hoy, o la del canvas en demo (fases fijas). */
export const dropsNow = () => (isDemo() ? new Date(DEMO_NOW) : new Date());

export const DROP_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Una consulta por petición aunque la pidan Inicio y la página (React.cache).
export const listDrops = cache(async (): Promise<DropsList> => (isDemo() ? demoDrops() : rpc<DropsList>('admin_drops')));

export const getDrop = cache(async (slug: string): Promise<DropDetail | null> => {
  if (!DROP_SLUG_RE.test(slug) || slug.length > 60) return null;
  return isDemo() ? demoDrop(slug) : rpc<DropDetail | null>('admin_drop', { p_slug: slug });
});

/** Emails con consentimiento de un drop (la base lo apunta en el registro). En demo, ninguno: no hay personas de ejemplo. */
export async function exportWaitlist(dropId: string): Promise<{ email: string; created_at: string }[]> {
  if (isDemo()) return [];
  return rpc('admin_waitlist_export', { p_drop: dropId });
}
