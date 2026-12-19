/*
 * Cliente de Supabase con la sesión del usuario (cookies), para el panel.
 * Usa la clave anónima: lo que puede hacer lo deciden RLS y las funciones admin_*.
 * Nunca la clave de servicio. Cookies httpOnly, secure en producción y sameSite lax.
 */
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { panelCookieOptions } from './supabase-cookies';

export async function supabaseUser() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: panelCookieOptions(),
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Desde un componente de servidor no se pueden escribir cookies: el proxy ya refresca la sesión.
        }
      },
    },
  });
}
