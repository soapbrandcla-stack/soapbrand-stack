/*
 * Lecturas de Ajustes y equipo para el panel (solo el dueño): Supabase con la
 * sesión del usuario (admin_settings, admin_team) o, en modo demo, los datos
 * del canvas (demo.ts). El modo de Stripe se deduce aquí, en el servidor, del
 * principio de la clave: la clave nunca sale de esta función.
 */
import { isDemo } from '@/modules/catalog/source';
import { supabaseUser } from '@/lib/supabase-server';
import { DEMO_INVITES, DEMO_MEMBERS } from './demo';
import { DEFAULT_SETTINGS, EMPTY_COMPANY, stripeMode, type Company, type InviteRow, type Member, type ShopSettings, type StripeMode } from './domain';

async function rpc<T>(fn: string): Promise<T> {
  const db = await supabaseUser();
  const { data, error } = await db.rpc(fn);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

type Raw = { peninsula_cents: number; free_from_cents: number; baleares_cents: number; workshop_rate_cents: number;
  company: { legal_name: string; tax_id: string; address: string; email: string } };

export async function getSettings(): Promise<{ settings: ShopSettings; company: Company }> {
  if (isDemo()) return { settings: DEFAULT_SETTINGS, company: EMPTY_COMPANY };
  const r = await rpc<Raw>('admin_settings');
  return {
    settings: { peninsulaCents: r.peninsula_cents, freeFromCents: r.free_from_cents, balearesCents: r.baleares_cents, workshopRateCents: r.workshop_rate_cents },
    company: { legalName: r.company.legal_name, taxId: r.company.tax_id, address: r.company.address, email: r.company.email },
  };
}

export async function getTeam(): Promise<{ members: Member[]; invites: InviteRow[] }> {
  if (isDemo()) return { members: DEMO_MEMBERS, invites: DEMO_INVITES };
  return rpc<{ members: Member[]; invites: InviteRow[] }>('admin_team');
}

export const currentStripeMode = (): StripeMode => stripeMode(process.env.STRIPE_SECRET_KEY);
