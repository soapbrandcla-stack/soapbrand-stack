import Link from 'next/link';
import { formatEuros } from '@/lib/money';
import { watchers, type MarketItem } from '@/modules/catalog/market';
import type { CatalogView } from '@/modules/catalog/view';
import { FotoPendiente } from '../FotoPendiente';
import { FotoReal } from '../FotoReal';

/** Una pieza como parte de incidencia: número, unidades, foto real (o «Foto pendiente»), nombre en script y su insulto. */
export function PieceCard({ item, view, index }: { item: MarketItem; view: CatalogView; index: number }) {
  const { product, left, label } = item;
  const sold = left <= 0;
  const photo = view.imagesOf(product)[0];
  const several = new Set(view.variantsOf(product.id).map((v) => v.priceCents)).size > 1;
  return (
    <article className={`x-card${sold ? ' is-sold' : ''}`} style={{ animationDelay: `${Math.min(index, 8) * 70}ms` }}>
      <div className="x-card-top x-mono">
        <span>PIEZA Nº {String(index + 1).padStart(3, '0')}</span>
        <span className={sold ? undefined : 'x-red'}>{sold ? 'UNIDADES 0' : product.showLeft === false ? '' : label}</span>
      </div>
      <div className="x-card-pic">
        {photo
          ? <FotoReal photo={photo} alt={photo.alt || product.name} sizes="(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 420px" fallback={<FotoPendiente label={product.name} />} />
          : <FotoPendiente label={product.name} />}
      </div>
      <h3>{product.name}</h3>
      <p><span className="x-mono" style={{ display: 'block' }}>Motivo de la incidencia</span>{product.description}</p>
      {!sold && <p className="x-mono">{watchers(product.slug)} personas mirando esta pieza</p>}
      <div className="x-card-foot">
        <span className="x-price">{several ? 'desde ' : ''}{formatEuros(view.fromPriceCents(product))}</span>
        {sold
          ? <Link className="x-ghost" href={`/p/${product.slug}`}>Ver en archivo</Link>
          : <Link className="x-cta" href={`/p/${product.slug}`} aria-label={`La quiero: ${product.name}`}>La quiero</Link>}
      </div>
      {sold && <span className="x-stamp" aria-hidden="true">VENDIDA</span>}
    </article>
  );
}
