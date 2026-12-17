import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/bolsa', '/checkout', '/pedido', '/lista-de-espera', '/api/', '/panel'] }], sitemap: `${siteUrl()}/sitemap.xml` };
}
