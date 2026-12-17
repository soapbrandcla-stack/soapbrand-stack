import Link from 'next/link';
import { formatEuros } from '@/lib/money';
import type { Product } from '@/modules/catalog/domain';
import type { CatalogView } from '@/modules/catalog/view';
import { FotoPendiente } from './FotoPendiente';
import { FotoReal } from './FotoReal';

/** Una pieza colgada de la barra. Con fotos reales enseña la primera; si no, «Foto pendiente» (nunca el mockup). */
export function ProductCard({ product, view }: { product: Product; view: CatalogView }) {
  const n = view.available(product);
  const variants = view.variantsOf(product.id);
  const several = new Set(variants.map((v) => v.priceCents)).size > 1;
  const photo = view.imagesOf(product)[0];
  return (
    <Link href={`/p/${product.slug}`} className="tk-piece">
      <span className="tk-piece-art">
        {n === 0 ? <span className="tk-sticker is-out">Agotado</span> : n <= 3 ? <span className="tk-sticker">Últimas</span> : null}
        {photo
          ? <FotoReal photo={photo} alt="" sizes="(max-width: 820px) 50vw, 280px" fallback={<FotoPendiente decorative />} />
          : <FotoPendiente decorative />}
      </span>
      <span className="tk-piece-name">{product.name}</span>
      <span className="tk-piece-price">{several ? 'desde ' : ''}{formatEuros(view.fromPriceCents(product))}</span>
    </Link>
  );
}
