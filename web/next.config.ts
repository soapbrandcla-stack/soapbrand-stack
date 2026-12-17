import type { NextConfig } from 'next';
import { photoRemotePattern } from './src/modules/catalog/photos';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Fotos de las piezas: se suben desde una acción del panel (≤ 4 MB, comprobado en src/modules/market/images.ts)
  // y el formulario lleva algo más. 4,5 MB es también lo más que acepta una función de Vercel. Vale para TODAS
  // las acciones (Next no deja ponerlo por acción): no lo subas sin pasar antes a subida directa a Storage.
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },
  // next/image sirve AVIF si el navegador lo acepta y si no WebP.
  // Pocos anchos (menos variantes que optimizar en Vercel) y caché larga: las fotos no cambian de URL.
  images: {
    // Fotos reales de las piezas: solo el bucket «productos» del propio proyecto (lo demás no se optimiza ni se pinta).
    // Las fotos editoriales locales (/colecciones/…) no necesitan nada.
    remotePatterns: [photoRemotePattern(process.env.NEXT_PUBLIC_SUPABASE_URL)].filter((p) => p !== null),
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 828, 1080, 1440, 2048],
    imageSizes: [128, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 31,
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
    ];
  },
};

export default nextConfig;
