import Link from 'next/link';
import { StoreFrame } from '@/components/StoreFrame';

// 404 general: se pinta con el layout raíz (sin marco), así que pone el de la tienda.
export default function NotFound() {
  return (
    <StoreFrame>
      <h1>Aquí no hay nada en el tambor</h1>
      <p className="tk-lede">Esa página no existe o su drop todavía no se ha anunciado.</p>
      <p><Link className="tk-btn" href="/drops">Ver los drops</Link></p>
    </StoreFrame>
  );
}
