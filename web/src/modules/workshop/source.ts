/*
 * Lecturas del Taller: Supabase (sesión del usuario y funciones admin_workshop,
 * admin_work_order, admin_workshop_options y admin_materials) o, en modo demo,
 * el taller de ejemplo del diseño (Taller.dc.html).
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { DEMO_TODAY, demoMaterials, demoOptions, demoSummary, demoWorkOrder, demoWorkshop } from './demo';
import { workshopSummary, type MaterialsList, type WorkOrderDetail, type Workshop, type WorkshopOptions, type WorkshopSummary } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEMO_ID = /^(ot|m)-[a-z0-9-]{1,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** «Hoy» del taller: el de verdad, o el del canvas en demo (la urgencia sale como en el diseño). */
export const workshopNow = () => (isDemo() ? new Date(DEMO_TODAY) : new Date());

/** La semana que contiene `week` (AAAA-MM-DD; por defecto, hoy). Una consulta por petición (Inicio y la página). */
export const getWorkshop = cache(async (week: string | null = null): Promise<Workshop> => {
  if (isDemo()) return demoWorkshop();
  return rpc<Workshop>('admin_workshop', { p_week: week && DATE.test(week) ? week : null });
});

export async function getWorkOrder(id: string): Promise<WorkOrderDetail | null> {
  if (isDemo()) return DEMO_ID.test(id) ? demoWorkOrder(id) : null;
  if (!UUID_RE.test(id)) return null;
  return rpc<WorkOrderDetail | null>('admin_work_order', { p_id: id });
}

export async function getWorkshopOptions(): Promise<WorkshopOptions> {
  return isDemo() ? demoOptions() : rpc<WorkshopOptions>('admin_workshop_options');
}

/** Materiales activos y, si se pide uno, sus últimos movimientos. */
export const getMaterials = cache(async (id: string | null = null): Promise<MaterialsList> => {
  if (isDemo()) {
    const list = demoMaterials();
    return id && !list.materials.some((m) => m.id === id) ? { ...list, movements: [] } : list;
  }
  return rpc<MaterialsList>('admin_materials', { p_id: id && UUID_RE.test(id) ? id : null });
});

/** La ficha de un material (o null si no existe). */
export async function getMaterial(id: string) {
  if (!(isDemo() ? DEMO_ID.test(id) : UUID_RE.test(id))) return null;
  const list = await getMaterials(id);
  const m = list.materials.find((x) => x.id === id);
  return m ? { material: m, movements: list.movements } : null;
}

/** «Taller esta semana» de Inicio: datos reales; en demo, las cifras del canvas de Inicio. */
export async function getWorkshopSummary(): Promise<WorkshopSummary> {
  return isDemo() ? demoSummary() : workshopSummary(await getWorkshop());
}
