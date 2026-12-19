import { StoreFrame } from '@/components/StoreFrame';

/* Todas las páginas de la tienda llevan su marco; el panel queda fuera de este grupo. */
export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return <StoreFrame>{children}</StoreFrame>;
}
