import type { Metadata, Viewport } from 'next';
import { Footer, Header } from '@/components/Header';
import { StoreChrome } from '@/components/StoreChrome';
import { isDemo } from '@/modules/catalog/source';
import { siteUrl } from '@/lib/env';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "SOAPBRXND · Are you sure you're going to wear this shit???", template: '%s | SOAPBRXND' },
  description: 'Ropa hecha a mano por alguien que odia hacer ropa. Piezas únicas o de pocas unidades, colecciones, diseño gráfico y customs.',
  openGraph: { siteName: 'SOAPBRXND', locale: 'es_ES', type: 'website' },
};
export const viewport: Viewport = { themeColor: '#0a0a0a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;700&family=Pinyon+Script&family=Silkscreen:wght@400;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <StoreChrome demo={isDemo() && <p className="tk-demo">Modo demo: catálogo de ejemplo, sin pagos</p>} header={<Header />} footer={<Footer />}>
          {children}
        </StoreChrome>
      </body>
    </html>
  );
}
