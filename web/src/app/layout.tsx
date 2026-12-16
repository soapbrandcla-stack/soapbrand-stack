import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans, Pinyon_Script } from 'next/font/google';
import { Footer, Header } from '@/components/Header';
import { StoreChrome } from '@/components/StoreChrome';
import { isDemo } from '@/modules/catalog/source';
import { siteUrl } from '@/lib/env';
import './globals.css';

// Fuentes alojadas en la propia web (sin hoja de estilos de Google que bloquee el primer pintado).
const sans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '700'], display: 'swap', variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '700'], display: 'swap', variable: '--font-mono' });
const script = Pinyon_Script({ subsets: ['latin'], weight: '400', display: 'swap', variable: '--font-script' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "SOAPBRXND · Are you sure you're going to wear this shit???", template: '%s | SOAPBRXND' },
  description: 'Ropa hecha a mano por alguien que odia hacer ropa. Piezas únicas o de pocas unidades, colecciones, diseño gráfico y customs.',
  openGraph: { siteName: 'SOAPBRXND', locale: 'es_ES', type: 'website' },
};
export const viewport: Viewport = { themeColor: '#0a0a0a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${sans.variable} ${mono.variable} ${script.variable}`}>
      <body>
        <StoreChrome demo={isDemo() && <p className="tk-demo">Modo demo: catálogo de ejemplo, sin pagos</p>} header={<Header />} footer={<Footer />}>
          {children}
        </StoreChrome>
      </body>
    </html>
  );
}
