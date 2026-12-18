/*
 * Lecturas de Contenido web para el panel (dueño y tienda): Supabase con la
 * sesión del usuario (admin_content, admin_content_history) o, en modo demo,
 * los textos de la tienda sin cambios (demo.ts).
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { DEMO_WHEN, demoHistory, demoRows } from './demo';
import { CONTENT_SECTIONS, sectionWhen, type ContentRow, type ContentSection, type HistoryEntry, type SectionId } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** Todas las filas guardadas (una consulta por petición). */
export const contentRows = cache(async (): Promise<ContentRow[]> => (isDemo() ? demoRows() : rpc<ContentRow[]>('admin_content')));

export async function contentHistory(section: ContentSection): Promise<HistoryEntry[]> {
  if (isDemo() || section.legal) return demoHistory();
  return rpc<HistoryEntry[]>('admin_content_history', { p_section: section.id });
}

/** «Cuándo se cambió» de cada sección para el menú. */
export function sectionWhens(rows: ContentRow[], now: Date = new Date()): Record<SectionId, string> {
  if (isDemo()) return DEMO_WHEN;
  return Object.fromEntries(CONTENT_SECTIONS.map((s) => [s.id, sectionWhen(s, rows, now)])) as Record<SectionId, string>;
}
