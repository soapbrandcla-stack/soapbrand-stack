'use server';
/*
 * Tienda: «Avísame» (lista de espera con doble opt-in), su confirmación y su
 * baja, y «Tengo llave» en /drops/<slug>. Todo en el servidor con la clave de
 * servicio; a la base solo le llegan huellas (ver ./flows.ts y ./secure.ts). El
 * navegador solo recibe cookies httpOnly: el token del permiso de compra y un id
 * de sesión para el freno. Sin JS: formularios normales que vuelven con el
 * resultado. En modo demo no se guarda nada, no hay llaves y no sale ningún correo.
 */
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { siteUrl } from '@/lib/env';
import { serviceRpc } from '@/lib/supabase-service';
import { getCatalog, isDemo } from '@/modules/catalog/source';
import { mailConfigured, sendMail } from '@/modules/mail/send';
import { confirmWaitlist, redeemWithKey, requestWaitlist, withdrawWaitlist } from './flows';
import { clientNetwork, readSecret } from './secure';
import { addGrant, COOKIE_MAX_AGE, GRANTS_COOKIE, parseGrants, SESSION_COOKIE, sessionIdOf } from './store';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const configured = () => !isDemo() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
const cookieOpts = { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: COOKIE_MAX_AGE } as const;

async function dropOf(f: FormData) {
  const slug = String(f.get('drop') ?? '');
  if (!SLUG.test(slug) || slug.length > 80) redirect('/drops');
  const view = await getCatalog();
  const drop = view.dropBySlug(slug);
  if (!drop) redirect('/drops');
  return { drop, phase: view.phaseOf(drop) };
}

async function network(): Promise<string> {
  const h = await headers();
  return clientNetwork(h.get('x-forwarded-for'), h.get('x-real-ip'));
}

export async function joinWaitlist(f: FormData): Promise<void> {
  const { drop } = await dropOf(f);
  const back = `/drops/${drop.slug}`;
  if (!configured()) redirect(`${back}?avisame=demo#avisame`);
  const code = await requestWaitlist(
    { drop: { id: drop.id, slug: drop.slug, name: drop.name }, email: String(f.get('email') ?? '').slice(0, 300),
      consent: f.get('consentimiento') === '1', hp: String(f.get('hp_x7') ?? '').slice(0, 200), network: await network() },
    {
      rpc: serviceRpc,
      // Como los correos de pedido: solo con Resend configurado.
      send: mailConfigured() ? (m) => sendMail(m, { apiKey: process.env.RESEND_API_KEY!, from: process.env.EMAIL_FROM! }) : null,
      rateSecret: readSecret(process.env.RATE_LIMIT_SECRET),
      waitlistSecret: readSecret(process.env.WAITLIST_SECRET),
      baseUrl: siteUrl(),
    },
  );
  redirect(`${back}?avisame=${code}#avisame`);
}

/** Confirmar el aviso (botón de /lista-de-espera/confirmar: POST, para que los antivirus del correo no lo confirmen solos). */
export async function confirmWaitlistAction(f: FormData): Promise<void> {
  const token = String(f.get('t') ?? '').slice(0, 100);
  if (!configured()) redirect('/lista-de-espera/confirmar?estado=demo');
  let r: { status: string; drop?: string };
  try {
    r = await confirmWaitlist(token, serviceRpc);
  } catch (e) {
    console.error('tienda: confirmar lista de espera', (e as Error).message);
    redirect('/lista-de-espera/confirmar?estado=error');
  }
  const status = ['ok', 'closed', 'invalid'].includes(r.status) ? r.status : 'error';
  redirect(`/lista-de-espera/confirmar?estado=${status}${r.drop && SLUG.test(r.drop) ? `&drop=${r.drop}` : ''}`);
}

/** Darse de baja (botón de /lista-de-espera/baja). La baja con un clic del cliente de correo va por /api/lista-de-espera/baja. */
export async function withdrawWaitlistAction(f: FormData): Promise<void> {
  const token = String(f.get('t') ?? '').slice(0, 200);
  if (!configured()) redirect('/lista-de-espera/baja?estado=demo');
  let r: string;
  try {
    r = await withdrawWaitlist(token, { rpc: serviceRpc, secret: readSecret(process.env.WAITLIST_SECRET) });
  } catch (e) {
    console.error('tienda: baja de la lista de espera', (e as Error).message);
    r = 'error';
  }
  redirect(`/lista-de-espera/baja?estado=${r}`);
}

export async function redeemKey(f: FormData): Promise<void> {
  const { drop } = await dropOf(f);
  const back = `/drops/${drop.slug}`;
  const code = String(f.get('llave') ?? '').slice(0, 80);
  if (!code.trim()) redirect(`${back}?llave=vacia#llave`);
  // Demo: no hay llaves de verdad y no se inventan. El flujo acaba en el error de siempre.
  if (!configured()) redirect(`${back}?llave=key_invalid&demo=1#llave`);
  const jar = await cookies();
  const session = sessionIdOf(jar.get(SESSION_COOKIE)?.value);
  if (session.fresh) jar.set(SESSION_COOKIE, session.id, cookieOpts);
  const r = await redeemWithKey(
    { dropId: drop.id, code, sessionId: session.id, network: await network() },
    { rpc: serviceRpc, rateSecret: readSecret(process.env.RATE_LIMIT_SECRET), keySecret: readSecret(process.env.DROP_KEY_SECRET) },
  );
  if (r.code !== 'ok' || !r.token) redirect(`${back}?llave=${r.code}#llave`);
  // 24 h como el permiso más largo; la base vuelve a mirar cada token (caducidad, drop y fase) en cada uso.
  jar.set(GRANTS_COOKIE, addGrant(parseGrants(jar.get(GRANTS_COOKIE)?.value), r.token).join('.'), cookieOpts);
  redirect(`${back}?llave=ok#llave`);
}
