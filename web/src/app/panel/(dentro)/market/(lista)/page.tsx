import Link from 'next/link';
import { Flash } from '@/components/panel/Flash';
import { PieceThumb } from '@/components/panel/PieceThumb';
import { StockAdjust } from '@/components/panel/StockAdjust';
import { euros, pct } from '@/modules/crm/domain';
import {
  canWriteMarket, CATEGORY_LABEL, dropLabel, filterPieces, fromPrice, MARKET_TABS, pieceMargin, pieceState, runLabel, severalPrices, STATE_CHIP,
  STATE_LABEL, stockSummary, tabCounts,
} from '@/modules/market/domain';
import { listMarket } from '@/modules/market/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Market y stock' };

type Search = { estado?: string; coleccion?: string; ajustar?: string; aviso?: string; error?: string };

const EMPTY: Record<string, [string, string]> = {
  market: ['El Market está vacío', 'O se ha vendido todo o no hay nada publicado. Una de las dos es buena noticia.'],
  out: ['Nada agotado', 'Todavía. Dale tiempo.'],
  draft: ['Ni un borrador', 'O eres muy eficiente o no has diseñado nada. Sospechamos lo segundo.'],
  all: ['Ni una pieza', 'El taller está muy tranquilo. Demasiado.'],
};

const piezas = (n: number) => `${n} ${n === 1 ? 'pieza' : 'piezas'}`;

export default async function Market({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireStaff('market');
  const sp = await searchParams;
  const tab = MARKET_TABS.some((t) => t.key === sp.estado) ? sp.estado! : 'market';
  const m = await listMarket();
  const drop = m.drops.some((d) => d.id === sp.coleccion) ? sp.coleccion! : '';
  const rows = filterPieces(m.pieces, tab, drop);
  const counts = tabCounts(m.pieces, drop);
  const write = canWriteMarket(me.role);
  const k = m.kpis;
  const qs = (o: { estado?: string; ajustar?: boolean }) =>
    `/panel/market?estado=${o.estado ?? tab}${drop ? `&coleccion=${drop}` : ''}${o.ajustar ? '&ajustar=1#ajustar' : ''}`;
  const [emptyTitle, emptyText] = EMPTY[tab]!;
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Operación · inventario</span>
          <h1>Market y stock</h1>
          <p>Solo sale en la web lo que queda. Agotado es agotado: pasa solo a Archivo.</p>
        </div>
        {write && (
          <div className="pn-actions">
            <Link className="pn-btn" href={qs({ ajustar: true })}>Ajustar stock</Link>
            <Link className="pn-btn is-main" href="/panel/market/nueva">+ Nueva pieza</Link>
          </div>
        )}
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />

      <section aria-label="Resumen del Market"><dl className="pn-kpis">
        <div className="pn-card pn-kpi"><dt className="pn-m">En el Market</dt>
          <dd><strong>{piezas(k.market_pieces)}</strong></dd>
          <dd className="pn-dim">{k.market_units} {k.market_units === 1 ? 'unidad' : 'unidades'} a la venta</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Valor a precio de venta</dt>
          <dd><strong>{euros(k.market_value_cents)}</strong></dd>
          <dd className="pn-dim">Lo que entra si se vende todo (IVA incluido)</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Coste inmovilizado</dt>
          <dd><strong>{k.tied_cost_cents == null ? 'Sin coste' : euros(k.tied_cost_cents)}</strong></dd>
          <dd className="pn-dim">{k.tied_cost_cents == null
            ? 'Apunta materiales y horas en cada pieza para verlo'
            : `Materiales y horas ya gastados${k.costed_pieces < k.market_pieces ? ` (${k.costed_pieces} de ${piezas(k.market_pieces)} con coste)` : ''}`}</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Última unidad</dt>
          <dd><strong className={k.last_unit_pieces ? 'pn-warn' : undefined}>{piezas(k.last_unit_pieces)}</strong></dd>
          <dd className="pn-dim">Avisa en redes si quieres</dd></div>
      </dl></section>

      {write && sp.ajustar === '1' && <StockAdjust pieces={m.pieces} back="lista" />}

      <div className="pn-inline is-spread">
        <nav className="pn-pills" aria-label="Filtrar por estado">
          {MARKET_TABS.map((t) => (
            <Link key={t.key} href={qs({ estado: t.key })} className="pn-pill" aria-current={t.key === tab ? 'true' : undefined}>
              {t.label} · {counts[t.key] ?? 0}
            </Link>
          ))}
        </nav>
        <form className="pn-inline pn-search" action="/panel/market">
          <input type="hidden" name="estado" value={tab} />
          <label className="pn-field"><span className="pn-m">Colección</span>
            <select className="pn-in" name="coleccion" defaultValue={drop}>
              <option value="">Todas</option>
              {m.drops.map((d) => <option key={d.id} value={d.id}>{dropLabel(d)}</option>)}
            </select>
          </label>
          <button className="pn-btn" type="submit">Filtrar</button>
        </form>
      </div>

      <div className="pn-card pn-flush">
        {rows.length > 0 ? (
          <div className="pn-scroll">
            {/* Roles explícitos: en móvil las filas son tarjetas (display: flex) y Safari/VoiceOver perdería la tabla sin ellos. */}
            <table className="pn-t is-pieces" aria-label="Piezas" role="table">
              <thead role="rowgroup"><tr role="row">
                <th scope="col" role="columnheader">Pieza</th><th scope="col" role="columnheader">Tirada</th><th scope="col" role="columnheader">Stock por talla</th>
                <th scope="col" role="columnheader" className="pn-num">Precio</th><th scope="col" role="columnheader" className="pn-num">Margen</th><th scope="col" role="columnheader">Estado</th>
              </tr></thead>
              <tbody role="rowgroup">
                {rows.map((p) => {
                  const st = pieceState(p);
                  const price = fromPrice(p);
                  const mg = pieceMargin(p, m.rate_cents);
                  return (
                    <tr key={p.id} role="row">
                      <th scope="row" role="rowheader">
                        <Link className="pn-piece" href={`/panel/market/${p.slug}`}>
                          <PieceThumb url={p.image?.url} alt="" />
                          <span className="pn-stack-tight">
                            <span className="pn-pin pn-piece-name">{p.name}</span>
                            <span className="pn-dim pn-xsmall">{p.drop.name} · {CATEGORY_LABEL[p.support.category] ?? p.support.category}</span>
                          </span>
                        </Link>
                      </th>
                      <td role="cell" className="pn-dim" data-label="Tirada">{runLabel(p.edition, p.edition_size)}</td>
                      <td role="cell" className="pn-mono pn-small" data-label="Stock por talla">{stockSummary(p)}</td>
                      <td role="cell" className="pn-mono pn-num" data-label="Precio">{price == null ? '—' : `${severalPrices(p) ? 'desde ' : ''}${euros(price)}`}</td>
                      <td role="cell" className="pn-mono pn-num" data-label="Margen">{mg ? pct(mg.marginBp) : <span className="pn-dim">Sin coste</span>}</td>
                      <td role="cell" data-label="Estado"><span className={`pn-chip ${STATE_CHIP[st]}`}>{STATE_LABEL[st]}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pn-empty is-center">
            <span className="pn-pin">{emptyTitle}</span>
            <span className="pn-dim">{emptyText}</span>
          </div>
        )}
      </div>
      <p className="pn-dim pn-small">Margen sobre el precio sin IVA, con el precio más bajo de cada pieza: materiales, horas de taller a {euros(m.rate_cents)}/h, comisión de pago y packaging.</p>
    </>
  );
}
