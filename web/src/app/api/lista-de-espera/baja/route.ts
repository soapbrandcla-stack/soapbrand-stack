/*
 * Baja con un clic (RFC 8058): el cliente de correo hace un POST a la URL de la
 * cabecera List-Unsubscribe y la baja es inmediata. Un GET (alguien abre la URL
 * en el navegador, o un antivirus la visita) no da de baja: lleva a la página
 * con el botón.
 */
import { serviceRpc } from '@/lib/supabase-service';
import { isDemo } from '@/modules/catalog/source';
import { withdrawWaitlist } from '@/modules/drops/flows';
import { readSecret } from '@/modules/drops/secure';

export const dynamic = 'force-dynamic';

const tokenOf = (req: Request) => (new URL(req.url).searchParams.get('t') ?? '').slice(0, 200);
const text = (body: string, status: number) => new Response(body, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });

export async function POST(req: Request) {
  if (isDemo() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return text('Modo demo: no se ha borrado nada.', 200);
  try {
    const r = await withdrawWaitlist(tokenOf(req), { rpc: serviceRpc, secret: readSecret(process.env.WAITLIST_SECRET) });
    return r === 'ok' ? text('Baja hecha.', 200) : text(r === 'invalid' ? 'Enlace no válido.' : 'No disponible.', r === 'invalid' ? 400 : 503);
  } catch (e) {
    console.error('tienda: baja con un clic', (e as Error).message);
    return text('No se ha podido dar de baja.', 500);
  }
}

export async function GET(req: Request) {
  const url = new URL('/lista-de-espera/baja', req.url);
  url.searchParams.set('t', tokenOf(req));
  return Response.redirect(url, 303);
}
