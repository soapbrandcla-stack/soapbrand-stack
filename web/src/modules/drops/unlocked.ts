/*
 * Drops en fase «llave» que esta persona puede comprar: los tokens de la cookie
 * httpOnly, comprobados en la base (drop_key_grant_drops: vigentes, de ese drop
 * y con el drop aún en fase de llave). Sin Supabase (demo), ninguno.
 */
import { cookies } from 'next/headers';
import { cache } from 'react';
import { isDemo } from '@/modules/catalog/source';
import { serviceRpc } from '@/lib/supabase-service';
import { GRANTS_COOKIE, parseGrants } from './store';

const NONE: ReadonlySet<string> = new Set();

/** Los tokens de la cookie (para checkout_create, que los vuelve a comprobar). */
export async function grantTokens(): Promise<string[]> {
  return parseGrants((await cookies()).get(GRANTS_COOKIE)?.value);
}

export const unlockedDrops = cache(async (): Promise<ReadonlySet<string>> => {
  if (isDemo() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NONE;
  const tokens = await grantTokens();
  if (!tokens.length) return NONE;
  try {
    return new Set(await serviceRpc<string[]>('drop_key_grant_drops', { p_tokens: tokens }));
  } catch (e) {
    console.error('tienda: permisos de llave', (e as Error).message);
    return NONE;
  }
});
