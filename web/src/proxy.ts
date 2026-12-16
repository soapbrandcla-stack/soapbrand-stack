/*
 * Solo para /panel: pone la CSP con un nonce por petición, refresca la sesión
 * de Supabase en las cookies antes de pintar (los componentes de servidor no
 * pueden escribir cookies) y marca todo como privado y no indexable, también
 * en modo demo. La tienda no pasa por aquí. El permiso real lo deciden las
 * funciones admin_*.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { panelCookieOptions } from '@/lib/supabase-cookies';
import { panelCsp } from '@/modules/panel/csp';

export async function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = panelCsp(nonce, process.env.NODE_ENV === 'development', process.env.NEXT_PUBLIC_SUPABASE_URL);
  // Next lee la CSP de la petición para poner el nonce en sus <script>.
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    return NextResponse.next({ request: { headers } });
  };
  let response = forward();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key) {
    const db = createServerClient(url, key, {
      cookieOptions: panelCookieOptions(),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = forward();
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
        },
      },
    });
    await db.auth.getUser();
  }

  response.headers.set('Content-Security-Policy', csp);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export const config = { matcher: ['/panel/:path*', '/panel'] };
