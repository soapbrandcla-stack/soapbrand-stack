/*
 * Lecturas del CRM: Supabase (con la sesión del usuario y las funciones
 * admin_crm_*) o, en modo demo, los datos de ejemplo del diseño.
 */
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { demoCustom, demoCustomer, demoCustomers, demoCustoms } from './demo';
import type { CustomDetail, CustomerDetail, CustomerFacts, CustomSummary } from './domain';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

// Una sola consulta por petición aunque la pidan el layout y la página (React.cache).
export const listCustomers = cache(async (): Promise<CustomerFacts[]> =>
  isDemo() ? demoCustomers() : rpc<CustomerFacts[]>('admin_crm_customers'));

export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  if (isDemo()) return demoCustomer(id);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return rpc<CustomerDetail | null>('admin_crm_customer', { p_id: id });
}

export const listCustoms = cache(async (): Promise<CustomSummary[]> =>
  isDemo() ? demoCustoms() : rpc<CustomSummary[]>('admin_crm_customs'));

export async function getCustom(id: string): Promise<CustomDetail | null> {
  if (isDemo()) return demoCustom(id);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return rpc<CustomDetail | null>('admin_crm_custom', { p_id: id });
}
