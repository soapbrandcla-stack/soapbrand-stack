import { describe, expect, it } from 'vitest';
import { panelCookieOptions } from '@/lib/supabase-cookies';
import { panelCsp } from '@/modules/panel/csp';

describe('cookies de sesión del panel', () => {
  it('no las lee JavaScript, solo viajan por HTTPS en producción y no salen en peticiones de otros sitios', () => {
    expect(panelCookieOptions('production')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });
    expect(panelCookieOptions('development')).toMatchObject({ httpOnly: true, secure: false, sameSite: 'lax' });
  });
});

describe('CSP del panel', () => {
  const csp = panelCsp('abc123', false);
  const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' '));

  it('scripts solo propios y con el nonce de la petición; nada de eval en producción', () => {
    expect(directive('script-src')).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain('unsafe-eval');
    expect(panelCsp('x', true)).toContain("'unsafe-eval'");
  });

  it('nada de terceros, ni marcos, ni formularios hacia fuera; imágenes data: para el QR del TOTP', () => {
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(directive('img-src')).toBe("img-src 'self' data:");
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive('form-action')).toBe("form-action 'self'");
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'self'");
  });

  it('fotos reales de las piezas: solo el origen de Supabase (Storage), sin rutas ni comodines', () => {
    const withImg = panelCsp('n', false, 'https://abc.supabase.co/');
    expect(withImg.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src '))).toBe("img-src 'self' data: https://abc.supabase.co");
    expect(panelCsp('n', false, 'no es una url')).toContain("img-src 'self' data:;");
    expect(panelCsp('n', false, 'http://inseguro.example')).toContain("img-src 'self' data:;");
  });
});
