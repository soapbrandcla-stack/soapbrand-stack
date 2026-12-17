/*
 * Ficha de una pieza (alta y edición) y su tarjeta de coste y margen. Un solo
 * formulario (id «pieza»): los campos de coste y visibilidad están en la
 * columna lateral y se unen con el atributo form. Sin JavaScript.
 */
import { savePiece } from '@/modules/market/actions';
import { eurosExact } from '@/modules/orders/domain';
import {
  dropLabel, EDITION_LABEL, EDITIONS, fromPrice, hoursLabel, pieceMargin, severalPrices, type MarketOptions, type PieceDetail,
} from '@/modules/market/domain';
import { PAYMENT_FEE_BP, PAYMENT_FEE_FIXED_CENTS, VAT_BP } from '@/modules/finance/margin';

const OPTION_LABEL: Record<string, string> = { talla: 'Talla', medida: 'Medida', papel: 'Papel', tejido: 'Tejido', largo: 'Largo' };
export const optionLabel = (k: string) => OPTION_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

const euroField = (cents: number | undefined) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
const hoursField = (minutes: number | undefined) => (minutes == null ? '' : String(Math.round((minutes / 60) * 100) / 100).replace('.', ','));
const pctOf = (bp: number) => `${(bp / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`;

export function FichaCard({ piece, options }: { piece: PieceDetail | null; options: MarketOptions }) {
  const locked = piece !== null && piece.status !== 'draft';
  const supportFixed = piece !== null && piece.variants.length > 0;
  return (
    <section className="pn-card" aria-labelledby="ficha">
      <h2 id="ficha">Ficha</h2>
      <form id="pieza" action={savePiece} className="pn-form">
        <input type="hidden" name="id" value={piece?.id ?? ''} />
        <input type="hidden" name="volver" value={piece?.slug ?? 'nueva'} />
        <input type="hidden" name="con_coste" value="1" />
        <label className="pn-field"><span className="pn-m">Nombre</span>
          <input className="pn-in" name="nombre" required maxLength={120} defaultValue={piece?.name ?? ''} />
        </label>
        <label className="pn-field"><span className="pn-m">URL · /p/…</span>
          <input className="pn-in pn-mono" name="slug" maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={locked}
            defaultValue={piece?.slug ?? ''} placeholder="Vacía: sale del nombre" aria-describedby="slug-ayuda" />
          <span id="slug-ayuda" className="pn-dim pn-xsmall">{locked ? 'Ya salió en la web: la URL no cambia.' : 'Minúsculas, números y guiones.'}</span>
        </label>
        <label className="pn-field"><span className="pn-m">Colección</span>
          <select className="pn-in" name="coleccion" required defaultValue={piece?.drop.id ?? ''}>
            <option value="" disabled>Elige…</option>
            {options.drops.map((d) => <option key={d.id} value={d.id}>{dropLabel(d)}</option>)}
          </select>
        </label>
        {supportFixed ? (
          <div className="pn-field"><span className="pn-m">Tipo de prenda (soporte)</span>
            <input type="hidden" name="soporte" value={piece!.support.id} />
            <span className="pn-in pn-flat" style={{ display: 'flex', alignItems: 'center' }}>{piece!.support.name}</span>
            <span className="pn-dim pn-xsmall">Fijo: ya tiene tallas.</span>
          </div>
        ) : (
          <label className="pn-field"><span className="pn-m">Tipo de prenda (soporte)</span>
            <select className="pn-in" name="soporte" required defaultValue={piece?.support.id ?? ''}>
              <option value="" disabled>Elige…</option>
              {options.supports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label className="pn-field"><span className="pn-m">Arte</span>
          <select className="pn-in" name="arte" required defaultValue={piece?.artwork?.id ?? ''}>
            <option value="" disabled>Elige…</option>
            {options.artworks.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="pn-field"><span className="pn-m">Tirada</span>
          <select className="pn-in" name="tirada" required defaultValue={piece?.edition ?? ''}>
            <option value="" disabled>Elige…</option>
            {EDITIONS.map((e) => <option key={e} value={e}>{EDITION_LABEL[e]}</option>)}
          </select>
        </label>
        <label className="pn-field"><span className="pn-m">Unidades de la edición</span>
          <input className="pn-in pn-mono" name="unidades" type="number" min={1} max={9999} defaultValue={piece?.edition_size ?? ''} aria-describedby="unidades-ayuda" />
          <span id="unidades-ayuda" className="pn-dim pn-xsmall">Pieza única: 1. Stock de todas las tallas + vendidas no pasa de aquí.</span>
        </label>
        <label className="pn-field is-wide"><span className="pn-m">Descripción · búrlate del trabajo, nunca del cliente</span>
          <textarea className="pn-in" name="descripcion" rows={4} maxLength={2000} defaultValue={piece?.description ?? ''}
            placeholder="Ej.: tres semanas cosiendo esto para que digas «qué mono»." />
        </label>
        <label className="pn-field is-wide"><span className="pn-m">Composición y cuidados · sin bromas</span>
          <input className="pn-in" name="cuidados" maxLength={500} defaultValue={piece?.care ?? ''} placeholder="100 % algodón · lavar a 30 °C del revés" />
        </label>
      </form>
    </section>
  );
}

export function CostCard({ piece, rateCents }: { piece: PieceDetail | null; rateCents: number }) {
  const price = piece ? fromPrice(piece) : null;
  const m = piece ? pieceMargin(piece, rateCents) : null;
  const rate = eurosExact(rateCents).replace(',00', '');
  return (
    <section className="pn-card pn-stack pn-gap" aria-labelledby="coste">
      <h2 id="coste" className="pn-flat">Coste y margen</h2>
      <div className="pn-money"><span>Precio de venta{piece && severalPrices(piece) ? ' (el más bajo)' : ''}</span>
        <span className="pn-mono">{price == null ? 'Sin tallas' : eurosExact(price)}</span></div>
      <label className="pn-money"><span>Materiales (€)</span>
        <input form="pieza" className="pn-in" name="materiales" inputMode="decimal" defaultValue={euroField(piece?.cost?.materials_cents)} placeholder="0,00" /></label>
      <label className="pn-money"><span>Horas de taller × {rate}</span>
        <input form="pieza" className="pn-in" name="horas" inputMode="decimal" defaultValue={hoursField(piece?.cost?.minutes)} placeholder="0" /></label>
      <label className="pn-money"><span>Packaging (€)</span>
        <input form="pieza" className="pn-in" name="packaging" inputMode="decimal" defaultValue={euroField(piece?.cost?.packaging_cents)} placeholder="0,00" /></label>
      {m ? (
        <>
          <dl className="pn-pairs">
            <div><dt className="pn-dim">Precio sin IVA ({VAT_BP / 100} % incluido)</dt><dd className="pn-mono">{eurosExact(m.baseCents)}</dd></div>
            <div><dt className="pn-dim">Materiales</dt><dd className="pn-mono">−{eurosExact(m.materialsCents)}</dd></div>
            <div><dt className="pn-dim">Horas ({hoursLabel(piece!.cost!.minutes)} × {rate})</dt><dd className="pn-mono">−{eurosExact(m.labourCents)}</dd></div>
            <div><dt className="pn-dim">Comisión de pago con tarjeta (≈{pctOf(PAYMENT_FEE_BP)} + {eurosExact(PAYMENT_FEE_FIXED_CENTS)})</dt><dd className="pn-mono">−{eurosExact(m.feeCents)}</dd></div>
            <div><dt className="pn-dim">Packaging</dt><dd className="pn-mono">−{eurosExact(m.packagingCents)}</dd></div>
            <div className="is-total"><dt>Beneficio por unidad</dt><dd className="pn-mono">{eurosExact(m.profitCents)}</dd></div>
          </dl>
          <div className="pn-meter" role="img" aria-label={`Margen ${pctOf(m.marginBp ?? 0)}`}>
            <span style={{ width: `${Math.max(0, Math.min(100, (m.marginBp ?? 0) / 100))}%` }} />
          </div>
          <span className="pn-dim pn-small">Margen {pctOf(m.marginBp ?? 0)} sobre el precio sin IVA · precios con IVA incluido.</span>
        </>
      ) : (
        <p className="pn-dim pn-small">{price == null ? 'Sin coste: añade una talla con precio y apunta materiales y horas para ver el margen.' : 'Sin coste: apunta materiales y horas para ver el margen.'} Se calcula al guardar.</p>
      )}
    </section>
  );
}
