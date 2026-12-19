/*
 * Fotos reales en la tienda y el panel (revisión I-4 y M-1): solo se pintan las
 * del bucket «productos» del propio proyecto, con next/image (anchos a medida,
 * AVIF/WebP) y en una caja de proporción fija (4:5) que no mueve la página.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FotoReal } from '@/components/FotoReal';
import { isProjectPhoto, photoRemotePattern } from '@/modules/catalog/photos';

const ORIGIN = 'https://abcd1234.supabase.co';
const P = '40000000-0000-4000-8000-000000000001', N = '9b2f0d4e-1c3a-4e5b-8f6a-7d8e9f0a1b2c';
const URL_OK = `${ORIGIN}/storage/v1/object/public/productos/${P}/${N}.webp`;

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('qué fotos se pintan', () => {
  it('solo las del bucket «productos» del proyecto, por https', () => {
    expect(isProjectPhoto(URL_OK, ORIGIN)).toBe(true);
    expect(isProjectPhoto(URL_OK, `${ORIGIN}/`)).toBe(true);
    for (const url of [
      URL_OK.replace('abcd1234', 'otro-proyecto'), // otro proyecto de Supabase: lo controla un tercero
      URL_OK.replace('https://', 'http://'),
      URL_OK.replace('/productos/', '/otro/'),
      URL_OK.replace('/public/', '/sign/'),
      `${ORIGIN}/storage/v1/object/public/productos/../x.webp`,
      `${ORIGIN}/storage/v1/object/public/productos/${P}/${N}.webp?x=1`,
      'https://otra.web/x.webp', '', 'javascript:alert(1)',
    ]) expect(isProjectPhoto(url, ORIGIN), url).toBe(false);
    expect(isProjectPhoto(URL_OK, undefined)).toBe(false);
    expect(isProjectPhoto(URL_OK, 'http://abcd1234.supabase.co')).toBe(false);
  });

  it('next/image solo optimiza fotos de ese mismo sitio (remotePatterns sacado de NEXT_PUBLIC_SUPABASE_URL)', async () => {
    expect(photoRemotePattern(ORIGIN)).toEqual({ protocol: 'https', hostname: 'abcd1234.supabase.co', port: '', pathname: '/storage/v1/object/public/productos/**', search: '' });
    expect(photoRemotePattern(undefined)).toBeNull();
    expect(photoRemotePattern('http://127.0.0.1:54321')).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ORIGIN);
    const withEnv = (await import('../../next.config')).default;
    expect(withEnv.images?.remotePatterns).toEqual([photoRemotePattern(ORIGIN)]);
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const demo = (await import('../../next.config')).default;
    expect(demo.images?.remotePatterns).toEqual([]);
    // Las fotos editoriales locales (/colecciones/…) siguen sin configurar nada.
    expect(demo.images?.localPatterns).toBeUndefined();
  });
});

describe('FotoReal', () => {
  const render = (props: Parameters<typeof FotoReal>[0]) => renderToStaticMarkup(createElement(FotoReal, props));
  const fallback = createElement('svg', { 'data-todo': 'TODO-MATERIAL' });

  it('con una foto del proyecto: next/image con su tamaño, srcset, sizes y diferida', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ORIGIN);
    const html = render({ photo: { url: URL_OK, alt: 'Hoodie gris', width: 1920, height: 2400 }, sizes: '(max-width: 640px) 100vw, 400px', fallback });
    expect(html).toMatch(/^<img /);
    expect(html).toContain('alt="Hoodie gris"');
    expect(html).toContain('width="1920"');
    expect(html).toContain('height="2400"');
    expect(html).toContain('sizes="(max-width: 640px) 100vw, 400px"');
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(/srcSet="\/_next\/image\?url=https%3A%2F%2Fabcd1234\.supabase\.co/);
  });

  it('sin tamaño guardado (fila antigua), 4:5; la portada de la ficha, sin diferir y con prioridad', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ORIGIN);
    const html = render({ photo: { url: URL_OK, alt: '' }, alt: 'Hoodie', sizes: '100vw', preload: true, fallback });
    expect(html).toContain('width="1600"');
    expect(html).toContain('height="2000"');
    expect(html).toContain('alt="Hoodie"');
    expect(html).not.toContain('loading="lazy"');
    expect(html).toContain('fetchPriority="high"');
  });

  it('una foto de fuera del proyecto no se pide nunca (ni IP ni navegador del cliente a terceros): sale el hueco', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ORIGIN);
    expect(render({ photo: { url: 'https://otro.supabase.co/storage/v1/object/public/productos/a/b.webp', alt: 'x' }, sizes: '100vw', fallback }))
      .toBe('<svg data-todo="TODO-MATERIAL"></svg>');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    expect(render({ photo: { url: URL_OK, alt: 'x' }, sizes: '100vw', fallback })).toBe('<svg data-todo="TODO-MATERIAL"></svg>');
  });
});
