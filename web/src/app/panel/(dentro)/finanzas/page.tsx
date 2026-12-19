import Link from 'next/link';
import { eur, PeriodNav, periodQuery } from '@/components/panel/FinanceParts';
import { Flash } from '@/components/panel/Flash';
import { euros, pct } from '@/modules/crm/domain';
import { deltaLabel, MARGIN_TARGET_BP, parsePeriod, type AccountKey, type FinanceView, type SourceRow } from '@/modules/finance/domain';
import { PAYMENT_FEE_BP, PAYMENT_FEE_FIXED_CENTS } from '@/modules/finance/margin';
import { financeToday, getFinance } from '@/modules/finance/source';
import { isDemo } from '@/modules/catalog/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Finanzas' };

const hours = (min: number) => { const h = Math.round(min / 6) / 10; return `${Number.isInteger(h) ? h : String(h).replace('.', ',')} h`; };
const LABEL: Record<AccountKey, string> = {
  shop: 'Ventas de la tienda', customs: 'Customs cobrados', materials: 'Materiales', labour: 'Horas de taller', fees: 'Comisiones de pago (estimadas)',
  shipping: 'Envíos y embalaje', fixed: 'Gastos fijos mensuales', other: 'Otros gastos',
};
const TITLE = { mes: 'Cuenta del mes', trimestre: 'Cuenta del trimestre', anio: 'Cuenta del año' } as const;

export default async function Finanzas({ searchParams }: { searchParams: Promise<{ periodo?: string; ref?: string; aviso?: string; error?: string }> }) {
  await requireStaff('finanzas');
  const sp = await searchParams;
  const today = financeToday();
  const p = parsePeriod(sp.periodo, sp.ref, today);
  const q = periodQuery(p.kind, p.ref);
  let v: FinanceView | null = null;
  try {
    v = await getFinance(p);
  } catch (e) {
    console.error('panel: finanzas', (e as Error).message);
  }
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Control · dinero</span>
          <h1>Finanzas</h1>
          <p>Lo que entra, lo que cuesta hacerlo y lo que de verdad queda.</p>
        </div>
        <div className="pn-actions">
          <a className="pn-btn" href={`/panel/finanzas/exportar?${q}`} download>Exportar para la gestoría</a>
          <Link className="pn-btn is-main" href={`/panel/finanzas/gastos?${q}#gasto`}>+ Gasto</Link>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <PeriodNav p={p} base="/panel/finanzas" today={today} />
      {!v ? (
        <div className="pn-card pn-empty" role="alert">
          <span className="pn-pin">Vaya</span>
          <span>No se han podido cargar las cuentas. Recarga la página; si sigue, avisa.</span>
        </div>
      ) : <Body v={v} title={TITLE[p.kind]} label={p.label} demo={isDemo()} />}
    </>
  );
}

function Body({ v, title, label, demo }: { v: FinanceView; title: string; label: string; demo: boolean }) {
  const k = v.kpis;
  const below = k.marginBp != null && k.marginBp < MARGIN_TARGET_BP;
  return (
    <>
      <section aria-label="Resumen"><dl className="pn-kpis">
        <div className="pn-card pn-kpi"><dt className="pn-m">Ingresos</dt><dd><strong>{eur(k.revenueCents)}</strong></dd>
          <dd className={k.deltaBp != null && k.deltaBp > 0 ? 'pn-ok' : 'pn-dim'}>{deltaLabel(k.deltaBp, k.prevLabel)}</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Costes</dt><dd><strong>{eur(k.costsCents)}</strong></dd><dd className="pn-dim">Producción, pasarela, envíos, fijos</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Beneficio</dt><dd><strong>{eur(k.profitCents)}</strong></dd><dd className="pn-dim">Antes de impuestos</dd></div>
        <div className="pn-card pn-kpi"><dt className="pn-m">Margen</dt><dd><strong className={below ? 'pn-warn' : undefined}>{pct(k.marginBp)}</strong></dd>
          <dd className="pn-dim">Objetivo: {pct(MARGIN_TARGET_BP)}</dd></div>
      </dl></section>

      {!v.hasData ? (
        <div className="pn-card pn-empty is-center">
          <span className="pn-pin">Nada</span>
          <span className="pn-dim">Ni una venta ni un gasto en {label}. Paz contable, o que no se ha apuntado nada.</span>
        </div>
      ) : (
        <>
          <div className="pn-split">
            <div>
              <section className="pn-card pn-flush" aria-labelledby="cuenta">
                <h2 id="cuenta" className="pn-pad">{title}</h2>
                <div className="pn-scroll">
                  <table className="pn-t pn-fin-account">
                    <thead><tr><th scope="col">Concepto</th><th scope="col" className="pn-num">Importe</th><th scope="col" className="pn-num">% ingresos</th></tr></thead>
                    <tbody>
                      {v.account.filter((r) => r.key !== 'other' || r.cents !== 0).map((r) => (
                        <tr key={r.key}>
                          <th scope="row" className={r.cost ? 'pn-dim' : undefined}>
                            {LABEL[r.key]}{r.key === 'labour' && ` · ${hours(v.labour.minutes)} × ${euros(v.labour.rateCents)}`}
                          </th>
                          <td className="pn-mono pn-num">{r.cost && r.cents ? '−' : ''}{eur(r.cents)}</td>
                          <td className="pn-mono pn-num pn-dim">{pct(r.bp)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><th scope="row"><strong>Resultado</strong></th><td className="pn-mono pn-num"><strong>{eur(v.result.cents)}</strong></td><td className="pn-mono pn-num">{pct(v.result.bp)}</td></tr></tfoot>
                  </table>
                </div>
                <div className="pn-fin-notes">
                  <p className="pn-dim pn-small">Sin IVA (21 % incluido en los precios). Comisiones <strong>estimadas</strong> (≈ {String(PAYMENT_FEE_BP / 100).replace('.', ',')} % + {euros(PAYMENT_FEE_FIXED_CENTS)} por cobro, tarifa de tarjeta de Stripe) hasta guardar la real de cada cobro. Envíos: lo apuntado como gasto «Envíos»; el coste por pedido aún no se conoce («Sin dato»).</p>
                  {v.notes.oddOrders > 0 && <p className="pn-small pn-warn">{v.notes.oddOrders === 1 ? '1 pedido tiene' : `${v.notes.oddOrders} pedidos tienen`} más reembolsado que cobrado: se cuentan como reembolsados enteros. <Link href="/panel/pedidos">Revísalos en Pedidos</Link>.</p>}
                  {v.notes.uncostedOrders > 0 && <p className="pn-small pn-warn">{v.notes.uncostedOrders === 1 ? '1 pedido lleva' : `${v.notes.uncostedOrders} pedidos llevan`} piezas sin coste en el Market: su material y sus horas no restan. <Link href="/panel/market">Apunta el coste</Link>.</p>}
                  {v.notes.shippingChargedCents > 0 && <p className="pn-dim pn-small">«Ventas de la tienda» incluye {eur(v.notes.shippingChargedCents)} sin IVA de envíos que paga el cliente. El margen por colección, por canal y el del Inicio no los cuentan: mientras no se guarde el coste real de cada envío, entran y salen.</p>}
                  {v.notes.materialPurchasesCents > 0 && <p className="pn-dim pn-small">Compras de material del periodo: {eur(v.notes.materialPurchasesCents)} sin IVA. No restan aquí: su coste entra en «Materiales» cuando se vende la pieza.</p>}
                </div>
              </section>
            </div>
            <aside>
              <Methods v={v} demo={demo} />
              <section className="pn-card pn-fin-tax" aria-labelledby="impuestos">
                <div className="pn-card-head"><h2 id="impuestos">Aparta para impuestos</h2>{v.tax && <span className="pn-m">{v.tax.label}</span>}</div>
                <p className="pn-fin-big pn-mono">{v.tax ? eur(v.tax.cents) : '[IMPORTE] €'}</p>
                {v.tax && (
                  <dl className="pn-pairs">
                    <div><dt className="pn-dim">IVA repercutido (ventas)</dt><dd className="pn-mono">{eur(v.tax.outputVatCents)}</dd></div>
                    <div><dt className="pn-dim">IVA soportado (gastos)</dt><dd className="pn-mono">−{eur(v.tax.inputVatCents)}</dd></div>
                  </dl>
                )}
                {v.tax && v.tax.cents < 0 && <p className="pn-small">Sale a compensar: has soportado más IVA del que has cobrado.</p>}
                <p className="pn-dim pn-small">IVA repercutido menos soportado del trimestre, calculado con tus facturas. Es una estimación: la cifra final la da tu gestoría.</p>
              </section>
            </aside>
          </div>
          <Sources v={v} />
        </>
      )}
    </>
  );
}

function Methods({ v, demo }: { v: FinanceView; demo: boolean }) {
  return (
    <section className="pn-card pn-fin-methods" aria-labelledby="metodos">
      <h2 id="metodos">Cobros por método</h2>
      {v.methods.length ? (
        <ul className="pn-rows">
          {v.methods.map((m) => (
            <li key={m.key}>
              <span className="pn-money"><span>{m.label}</span><span className="pn-mono">{eur(m.cents)} · {pct(m.bp)}</span></span>
              <span className="pn-meter" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, Math.round((m.bp ?? 0) / 100)))}%` }} /></span>
            </li>
          ))}
        </ul>
      ) : <p className="pn-dim pn-small pn-flat">Sin cobros en este periodo.</p>}
      {demo
        ? <p className="pn-dim pn-small">Ejemplo del diseño: falta un método que ya no se ofrece, por eso no suma el 100 %.</p>
        : v.methods.some((m) => m.key === 'unknown') && <p className="pn-dim pn-small">Sin dato: pedidos cobrados antes de guardar el método (lo apunta el aviso de Stripe al cobrar) y customs, que no pasan por la tienda.</p>}
      <p className="pn-dim pn-xsmall pn-flat">Con IVA, neto de reembolsos. Tarjeta incluye Apple Pay y Google Pay.</p>
    </section>
  );
}

function Sources({ v }: { v: FinanceView }) {
  const row = (s: SourceRow) => (
    <tr key={s.key} role="row">
      <th scope="row" role="rowheader">{s.collection ? <span className="pn-pin pn-fin-pin">{s.name}</span> : s.name}</th>
      <td role="cell" className="pn-mono pn-num" data-label="Ingresos">{eur(s.revenueCents)}</td>
      <td role="cell" className="pn-mono pn-num" data-label="Coste">{s.costCents ? '−' : ''}{eur(s.costCents)}</td>
      <td role="cell" className="pn-mono pn-num" data-label="Beneficio">{eur(s.profitCents)}</td>
      <td role="cell" className={'pn-mono pn-num' + (s.marginBp != null && s.marginBp < MARGIN_TARGET_BP ? ' pn-warn' : '')} data-label="Margen">{pct(s.marginBp)}</td>
    </tr>
  );
  return (
    <section className="pn-card pn-flush" aria-labelledby="origen">
      <h2 id="origen" className="pn-pad">Margen por colección y por canal</h2>
      <div className="pn-scroll">
        <table className="pn-t is-pieces pn-fin-sources" role="table" aria-labelledby="origen">
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader">Origen</th><th scope="col" role="columnheader" className="pn-num">Ingresos</th><th scope="col" role="columnheader" className="pn-num">Coste</th>
            <th scope="col" role="columnheader" className="pn-num">Beneficio</th><th scope="col" role="columnheader" className="pn-num">Margen</th>
          </tr></thead>
          {v.collections.length > 0 && <tbody role="rowgroup">{v.collections.map(row)}</tbody>}
          <tbody role="rowgroup" className="pn-fin-channels">
            {v.channels.map((c) => row(c.key === 'tienda' ? { ...c, name: 'Tienda · todas las colecciones' } : c))}
          </tbody>
        </table>
      </div>
      <p className="pn-dim pn-small pn-pad">Margen de lo vendido tras materiales, horas de taller y comisiones (sin el envío que paga el cliente, que entra y sale, ni gastos del mes). Los customs cuentan sus horas reales fichadas. En ámbar, por debajo del objetivo ({pct(MARGIN_TARGET_BP)}).</p>
    </section>
  );
}
