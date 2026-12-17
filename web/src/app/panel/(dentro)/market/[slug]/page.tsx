import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PieceCard } from '@/components/expediente/PieceCard';
import { FotoPendiente } from '@/components/FotoPendiente';
import { FotoReal } from '@/components/FotoReal';
import { Flash } from '@/components/panel/Flash';
import { CostCard, FichaCard, optionLabel } from '@/components/panel/PieceForm';
import { StockAdjust } from '@/components/panel/StockAdjust';
import { unitsLabel } from '@/modules/catalog/market';
import { CatalogView } from '@/modules/catalog/view';
import { euros } from '@/modules/crm/domain';
import { moveImageAction, removeImage, saveVariant, unpublishPiece, uploadImage } from '@/modules/market/actions';
import {
  availableOf, dropLabel, lastUnitSizes, piecesLeft, pieceState, publishBlocker, runLabel, STATE_CHIP, STATE_LABEL, type PieceDetail,
} from '@/modules/market/domain';
import { MAX_IMAGES } from '@/modules/market/images';
import { getPiece } from '@/modules/market/source';
import { shortStamp } from '@/modules/orders/domain';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Pieza' };

type Search = { aviso?: string; error?: string; talla?: string };

const BLOCKER_TEXT = {
  publish_incomplete: 'elige la tirada y añade al menos una talla activa.',
  publish_no_stock: 'pon stock en alguna talla activa. Sin unidades saldría en el Archivo como «VENDIDA» sin haber vendido nada.',
} as const;

/** La tarjeta del Market de la tienda, con los datos de esta pieza (foto real o «Foto pendiente»). */
function preview(p: PieceDetail) {
  const variants = p.variants.filter((v) => v.active);
  const product = { id: p.id, slug: p.slug, dropId: p.drop.id, artworkId: p.artwork?.id ?? '', supportId: p.support.id, name: p.name,
    description: p.description, care: p.care, color: '#1a1a1e', showLeft: p.show_left, images: p.images.map((i) => ({ url: i.url, alt: i.alt, position: i.position })) };
  // Solo se usan la foto, las tallas y el precio de la pieza (sin fases del drop: la vista previa sale aunque sea un borrador).
  const view = new CatalogView({
    drops: [], artworks: [], supports: [], products: [product],
    variants: variants.map((v) => ({ id: v.id, productId: p.id, sku: v.sku, options: v.options, priceCents: v.price_cents, stock: v.stock, available: availableOf(v) })),
  });
  const left = piecesLeft(p), total = variants.reduce((a, v) => a + v.stock, 0);
  return { view, item: variants.length ? { product, left, total, label: unitsLabel(left, total) } : null };
}

export default async function Pieza({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  await requireStaff('market');
  const { slug } = await params;
  const sp = await searchParams;
  const form = await getPiece(slug);
  if (!form?.piece) notFound();
  const p = form.piece;
  const st = pieceState(p);
  const published = p.status === 'published';
  const last = lastUnitSizes(p);
  const blocker = publishBlocker(p);
  const keys = p.support.options.length ? p.support.options : ['talla'];
  const editing = sp.talla === 'nueva' ? null : p.variants.find((v) => v.id === sp.talla) ?? null;
  const showVariantForm = sp.talla === 'nueva' || editing !== null;
  const order = p.images.map((i) => i.id).join(',');
  const pv = preview(p);
  const back = <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="volver" value={p.slug} /></>;

  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/market">Market</Link><span aria-hidden="true">/</span><span>{p.name}</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">Pieza · {dropLabel(p.drop)} · {runLabel(p.edition, p.edition_size).toLowerCase()}</span>
          <h1 className="pn-pin pn-piece-title">{p.name}</h1>
        </div>
        <div className="pn-actions">
          {st === 'last' && last.length
            ? <span className="pn-chip is-warn">Última unidad en {last.join(', ')}</span>
            : <span className={`pn-chip ${STATE_CHIP[st]}`}>{STATE_LABEL[st]}</span>}
          {published && <Link className="pn-btn" href={`/p/${p.slug}`}>Ver en la web</Link>}
          {!published && <button className="pn-btn" type="submit" form="pieza" name="intencion" value="borrador">Guardar borrador</button>}
          <button className="pn-btn is-main" type="submit" form="pieza" name="intencion" value="publicar">Publicar cambios</button>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />

      <div className="pn-split">
        <div>
          <section className="pn-card pn-stack pn-gap" aria-labelledby="fotos">
            <div className="pn-card-head pn-flat"><h2 id="fotos" tabIndex={-1}>Fotos</h2><span className="pn-dim pn-small">La primera es la portada</span></div>
            {p.images.length ? (
              <ol className="pn-photos">
                {p.images.map((img, i) => (
                  <li key={img.id}>
                    <figure className="pn-photo">
                      <FotoReal photo={img} sizes="(max-width: 899px) 45vw, 200px" fallback={<FotoPendiente label={`${img.alt} (la foto no es del bucket del proyecto)`} className="" />} />
                      <figcaption>
                        <span>{i === 0 ? <strong className="pn-m">Portada · </strong> : null}{img.alt}</span>
                        <span className="pn-actions">
                          <form action={moveImageAction}>{back}<input type="hidden" name="orden" value={order} /><input type="hidden" name="foto_id" value={img.id} />
                            <button className="pn-btn" type="submit" name="mover" value="subir" disabled={i === 0} aria-label={`Mover antes la foto ${i + 1}`}>Mover antes</button>
                            <button className="pn-btn" type="submit" name="mover" value="bajar" disabled={i === p.images.length - 1} aria-label={`Mover después la foto ${i + 1}`}>Mover después</button>
                          </form>
                          <form action={removeImage}>{back}<input type="hidden" name="foto_id" value={img.id} />
                            <button className="pn-btn" type="submit" aria-label={`Quitar la foto ${i + 1}`}>Quitar</button>
                          </form>
                        </span>
                      </figcaption>
                    </figure>
                  </li>
                ))}
              </ol>
            ) : <p className="pn-dim pn-flat">Sin fotos todavía: en la web sale «Foto pendiente». Solo fotos reales de la pieza.</p>}
            {p.images.length < MAX_IMAGES && (
              <form action={uploadImage} className="pn-upload">
                {back}
                <label className="pn-field"><span className="pn-m">Foto</span>
                  <input type="file" name="foto" accept="image/jpeg,image/png,image/webp,image/avif" required aria-describedby="foto-ayuda" />
                </label>
                <label className="pn-field"><span className="pn-m">Qué se ve (texto alternativo)</span>
                  <input className="pn-in" name="alt" required maxLength={200} placeholder="Hoodie gris, de espaldas" />
                </label>
                <button className="pn-btn" type="submit">+ Subir foto</button>
                <span id="foto-ayuda" className="pn-dim pn-xsmall">JPEG, PNG, WebP o AVIF, hasta 4 MB. Se guarda en WebP, sin datos de ubicación ni de cámara.</span>
              </form>
            )}
          </section>

          <FichaCard piece={p} options={form} />

          <section className="pn-card pn-flush" aria-labelledby="tallas">
            <div className="pn-card-head pn-pad"><h2 id="tallas">Variantes</h2>
              <Link className="pn-btn" href={`/panel/market/${p.slug}?talla=nueva#talla-form`}>+ {optionLabel(keys[0]!)}</Link></div>
            {p.variants.length ? (
              <div className="pn-scroll">
                <table className="pn-t is-narrow">
                  <thead><tr>
                    <th scope="col">{keys.map(optionLabel).join(' · ')}</th><th scope="col">SKU</th><th scope="col" className="pn-num">Precio</th>
                    <th scope="col" className="pn-num">Stock</th><th scope="col" className="pn-num">Reservas</th><th scope="col" className="pn-num">Vendidas</th>
                    <th scope="col"><span className="pn-sr">Editar</span></th>
                  </tr></thead>
                  <tbody>
                    {p.variants.map((v) => (
                      <tr key={v.id}>
                        <th scope="row">{v.label || 'Única'}{!v.active && <> <span className="pn-chip">Inactiva</span></>}</th>
                        <td className="pn-mono pn-dim pn-xsmall pn-nowrap">{v.sku}</td>
                        <td className="pn-mono pn-num">{euros(v.price_cents)}</td>
                        <td className={'pn-mono pn-num' + (v.active && availableOf(v) === 1 ? ' pn-warn' : '')}>{v.stock}</td>
                        <td className="pn-mono pn-num pn-dim">{v.held}</td>
                        <td className="pn-mono pn-num pn-dim">{v.sold}</td>
                        <td><Link className="pn-small" href={`/panel/market/${p.slug}?talla=${v.id}#talla-form`}>Editar<span className="pn-sr"> {v.label || 'Única'}</span></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pn-dim pn-pad">Sin tallas: añade al menos una con precio para poder publicarla.</p>}
            {showVariantForm && (
              <form action={saveVariant} className="pn-form pn-pad pn-gap-bottom" id="talla-form" aria-label={editing ? `Editar ${editing.label}` : 'Nueva talla'}>
                {back}
                <input type="hidden" name="talla_id" value={editing?.id ?? ''} />
                <input type="hidden" name="claves" value={keys.join(',')} />
                {keys.map((k) => (
                  <label key={k} className="pn-field"><span className="pn-m">{optionLabel(k)}</span>
                    <input className="pn-in" name={`opcion_${k}`} required maxLength={40} defaultValue={editing?.options[k] ?? ''} />
                  </label>
                ))}
                <label className="pn-field"><span className="pn-m">SKU</span>
                  <input className="pn-in pn-mono" name="sku" required maxLength={60} defaultValue={editing?.sku ?? ''} placeholder="OF-HOO-M" />
                </label>
                <label className="pn-field"><span className="pn-m">Precio (IVA incluido, €)</span>
                  <input className="pn-in pn-mono" name="precio" required inputMode="decimal" defaultValue={editing ? (editing.price_cents / 100).toFixed(2).replace('.', ',') : ''} placeholder="124" />
                </label>
                {editing ? (
                  <label className="pn-check"><span>Activa (se vende)</span><input type="checkbox" name="activa" value="1" defaultChecked={editing.active} /></label>
                ) : (
                  <label className="pn-field"><span className="pn-m">Stock inicial</span>
                    <input className="pn-in pn-mono" name="stock" type="number" min={0} max={99999} defaultValue={0} />
                  </label>
                )}
                <div className="pn-actions is-wide">
                  <button className="pn-btn is-main" type="submit">{editing ? 'Guardar talla' : 'Añadir'}</button>
                  <Link className="pn-btn" href={`/panel/market/${p.slug}`}>Cancelar</Link>
                </div>
              </form>
            )}
          </section>

          <StockAdjust pieces={[p]} back={p.slug} id="stock" />

          <section className="pn-card" aria-labelledby="movimientos">
            <h2 id="movimientos">Movimientos de stock</h2>
            {p.movements.length ? (
              <ol className="pn-rows">
                {p.movements.map((mv, i) => (
                  <li className="pn-row" key={i}>
                    <time className="pn-mono pn-dim pn-xsmall pn-stamp" dateTime={mv.at}>{shortStamp(mv.at)}</time>
                    <span><span className="pn-mono">{mv.sku} {mv.delta > 0 ? `+${mv.delta}` : `−${Math.abs(mv.delta)}`} → {mv.stock_after}</span><br />
                      <span className="pn-dim pn-small">{mv.reason}{mv.actor ? ` · ${mv.actor}` : ''}</span></span>
                  </li>
                ))}
              </ol>
            ) : <p className="pn-dim pn-flat">Ningún ajuste hecho desde el panel. Las ventas y reembolsos están en cada pedido.</p>}
          </section>
        </div>

        <aside>
          <CostCard piece={p} rateCents={form.rate_cents} />
          <section className="pn-card pn-stack" aria-labelledby="asi-sale">
            <h2 id="asi-sale" className="pn-flat">Así sale en el Market</h2>
            {pv.item ? (
              <div className="pn-preview" inert>
                <PieceCard item={pv.item} view={pv.view} index={0} />
              </div>
            ) : <p className="pn-dim pn-flat">Sin tallas activas: no sale en el Market.</p>}
          </section>
          <section className="pn-card pn-stack" aria-labelledby="visibilidad">
            <h2 id="visibilidad" className="pn-flat">Visibilidad</h2>
            <p className="pn-small pn-flat">{published ? (st === 'soon' ? 'Publicada: sale en la web cuando abra su drop.' : 'Publicada: sale en la web.') : p.status === 'hidden' ? 'Despublicada: no sale en la web.' : 'Borrador: no sale en la web.'}</p>
            {blocker && <p className="pn-small pn-flat"><strong>Para publicar: </strong>{BLOCKER_TEXT[blocker]}</p>}
            <label className="pn-check"><span>Mostrar «quedan X»</span><input form="pieza" type="checkbox" name="quedan" value="1" defaultChecked={p.show_left} /></label>
            {published && (
              <form action={unpublishPiece}>{back}<button className="pn-btn" type="submit">Despublicar</button></form>
            )}
            <span className="pn-dim pn-small">Al llegar a 0 sale del Market y pasa a Archivo con su ficha. «Mostrar quedan X» se guarda con «{published ? 'Publicar cambios' : 'Guardar borrador'}».</span>
          </section>
          {/* En móvil la cabecera queda muy arriba: los mismos botones al final de la ficha. */}
          <div className="pn-card pn-stack">
            <p className="pn-dim pn-small pn-flat">Guarda la ficha antes de subir fotos, añadir tallas o ajustar stock: esas acciones recargan la página y lo que no hayas guardado se pierde.</p>
            <div className="pn-actions">
              {!published && <button className="pn-btn" type="submit" form="pieza" name="intencion" value="borrador">Guardar borrador</button>}
              <button className="pn-btn is-main" type="submit" form="pieza" name="intencion" value="publicar">Publicar cambios</button>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
