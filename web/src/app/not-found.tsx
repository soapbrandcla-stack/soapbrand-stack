import Link from 'next/link';
import { StoreFrame } from '@/components/StoreFrame';
import { siteTexts } from '@/modules/content/site';

// 404 general: se pinta con el layout raíz (sin marco), así que pone el de la tienda.
export default async function NotFound() {
  const t = await siteTexts();
  return (
    <StoreFrame>
      <h1>Aquí no hay nada en el tambor</h1>
      <p className="tk-lede">{t['micro.404']}</p>
      <p><Link className="tk-btn" href="/drops">Ver los drops</Link></p>
    </StoreFrame>
  );
}
