'use server';
/*
 * Tienda: «Avísame» (lista de espera) y «Tengo llave» en /drops/<slug>. Todo en
 * el servidor con la clave de servicio (waitlist_join, drop_key_redeem); el
 * navegador solo recibe una cookie httpOnly con el token del permiso de compra.
 * Sin JS: formularios normales que vuelven a la ficha del drop con el resultado.
 * En modo demo no se guarda nada y no hay llaves (no se inventan).
 */
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCatalog, isDemo } from '@/modules/catalog/source';
import { serviceRpc } from '@/lib/supabase-service';
import { addGrant, GRANTS_COOKIE, keyCode, parseGrants, sessionHash, waitlistCode } from './store';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const configured = () => !isDemo() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

async function dropOf(f: FormData) {
  const slug = String(f.get('drop') ?? '');
  if (!SLUG.test(slug) || slug.length > 80) redirect('/drops');
  const view = await getCatalog();
  const drop = view.dropBySlug(slug);
  if (!drop) redirect('/drops');
  return { drop, phase: view.phaseOf(drop) };
}

export async function joinWaitlist(f: FormData): Promise<void> {
  const { drop } = await dropOf(f);
  const back = `/drops/${drop.slug}`;
  if (!configured()) redirect(`${back}?avisame=demo#avisame`);
  let code = 'ok';
  try {
    await serviceRpc('waitlist_join', {
      p_drop: drop.id, p_email: String(f.get('email') ?? '').slice(0, 300), p_consent: f.get('consentimiento') === '1', p_hp: String(f.get('web') ?? '').slice(0, 200),
    });
  } catch (e) {
    code = waitlistCode((e as Error).message);
    if (code === 'error') console.error('tienda: lista de espera', (e as Error).message);
  }
  redirect(`${back}?avisame=${code}#avisame`);
}

export async function redeemKey(f: FormData): Promise<void> {
  const { drop } = await dropOf(f);
  const back = `/drops/${drop.slug}`;
  const code = String(f.get('llave') ?? '').slice(0, 80);
  if (!code.trim()) redirect(`${back}?llave=vacia#llave`);
  // Demo: no hay llaves de verdad y no se inventan. El flujo acaba en el error de siempre.
  if (!configured()) redirect(`${back}?llave=key_invalid&demo=1#llave`);
  const h = await headers();
  let r: { ok: boolean; error?: string; token?: string; expires_at?: string };
  try {
    r = await serviceRpc('drop_key_redeem', { p_drop: drop.id, p_code: code, p_session: sessionHash(h.get('x-forwarded-for'), h.get('x-real-ip')) });
  } catch (e) {
    console.error('tienda: canjear llave', (e as Error).message);
    redirect(`${back}?llave=error#llave`);
  }
  if (!r.ok || !r.token) redirect(`${back}?llave=${keyCode(r.error)}#llave`);
  const jar = await cookies();
  // 24 h como el permiso más largo; la base vuelve a mirar cada token (caducidad, drop y fase) en cada uso.
  jar.set(GRANTS_COOKIE, addGrant(parseGrants(jar.get(GRANTS_COOKIE)?.value), r.token).join('.'), {
    path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 86_400,
  });
  redirect(`${back}?llave=ok#llave`);
}
