/*
 * Presupuesto del custom: hoja A4 que se guarda como PDF con el diálogo de
 * impresión del navegador (sin generar el PDF en el servidor ni dependencias).
 * En pantalla, sistema Expediente; al imprimir, fondo blanco para no gastar tinta.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PrintButton } from '@/components/panel/PrintButton';
import { customCode, euros, pct, shortDate } from '@/modules/crm/domain';
import { companyLines, quoteAmounts, quoteClient, QUOTE_TERMS, quoteValidity } from '@/modules/crm/quote';
import { getCustom, getQuoteCompany } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Presupuesto' };

const LONG_DATE = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' });

export default async function Presupuesto({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff('customs');
  const { id } = await params;
  const c = await getCustom(id);
  if (!c) notFound();
  const code = customCode(c.number);
  const amounts = quoteAmounts(c);
  const back = `/panel/customs/${c.id}`;
  const crumb = (
    <nav aria-label="Ruta" className="pn-m pn-crumb pn-noprint">
      <Link href="/panel/customs">Customs</Link><span aria-hidden="true">/</span><Link href={back}>{code}</Link><span aria-hidden="true">/</span><span>Presupuesto</span>
    </nav>
  );
  if (!amounts) {
    return (
      <>
        {crumb}
        <header className="pn-head pn-noprint">
          <div><span className="pn-m">Presupuesto · {code}</span><h1>Sin precio no hay presupuesto</h1></div>
          <div className="pn-actions"><Link className="pn-btn is-main" href={back}>Volver a la ficha</Link></div>
        </header>
        <div className="pn-empty pn-noprint">
          <span className="pn-pin">Falta el precio</span>
          <span className="pn-dim">Este encargo aún no tiene líneas de presupuesto con importe. Ponlas en la ficha («Editar líneas») y vuelve aquí para guardarlo como PDF.</span>
        </div>
      </>
    );
  }
  const { company, showTaxId } = await getQuoteCompany();
  const from = companyLines(company, { showTaxId });
  const to = quoteClient(c.customer);
  const today = LONG_DATE.format(new Date());
  return (
    <>
      {crumb}
      <header className="pn-head pn-noprint">
        <div>
          <span className="pn-m">Presupuesto · {code}</span>
          <h1>Presupuesto {code}</h1>
          <p>Hoja A4 lista para guardar como PDF: en el diálogo de impresión, elige «Guardar como PDF». Al imprimir sale con fondo blanco.</p>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href={back}>Volver a la ficha</Link>
          <PrintButton label="Guardar como PDF" />
        </div>
      </header>
      <article className="pn-quote" aria-labelledby="presupuesto-titulo">
        <header className="pn-quote-head">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG de la marca, igual en pantalla y en papel */}
          <img className="pn-quote-logo" src="/marca/logotipo.svg" alt="SOAPBRXND" width={64} height={58} />
          <dl className="pn-quote-meta">
            <div><dt className="pn-m">Presupuesto</dt><dd className="pn-mono">{code}</dd></div>
            <div><dt className="pn-m">Fecha</dt><dd>{today}</dd></div>
          </dl>
        </header>
        <h2 id="presupuesto-titulo" className="pn-pin pn-quote-title">{c.title}</h2>

        <div className="pn-quote-parties">
          <section aria-labelledby="q-de">
            <h3 className="pn-m" id="q-de">De</h3>
            <p className="pn-quote-lines">
              <span>{from.name}</span>
              <span>{from.address}</span>
              <span>{from.email}</span>
              <span>NIF: {from.taxId}</span>
            </p>
          </section>
          <section aria-labelledby="q-para">
            <h3 className="pn-m" id="q-para">Para</h3>
            <p className="pn-quote-lines"><span>{to.name}</span><span>{to.contact}</span></p>
          </section>
        </div>

        <section aria-labelledby="q-resumen">
          <h3 className="pn-m" id="q-resumen">Resumen del encargo</h3>
          <p className="pn-pre pn-flat">{c.brief || 'Sin resumen.'}</p>
          {(c.event_label || c.event_date || c.due_date) && (
            <p className="pn-dim pn-small">
              {[c.event_label && `Evento: ${c.event_label}`, c.event_date && `Fecha del evento: ${shortDate(c.event_date)}`, c.due_date && `Entrega prevista: ${shortDate(c.due_date)}`]
                .filter(Boolean).join(' · ')}
            </p>
          )}
        </section>

        <table className="pn-t pn-quote-table">
          <caption className="tk-sr">Líneas del presupuesto</caption>
          <thead><tr><th scope="col">Concepto</th><th scope="col" className="is-num">Importe (IVA incl.)</th></tr></thead>
          <tbody>
            {c.quote_lines.map((l, i) => <tr key={i}><th scope="row">{l.concept}</th><td className="pn-mono is-num">{euros(l.cents)}</td></tr>)}
          </tbody>
          <tfoot>
            <tr><th scope="row">Base imponible</th><td className="pn-mono is-num">{euros(amounts.baseCents)}</td></tr>
            <tr><th scope="row">IVA ({pct(amounts.vatBp)})</th><td className="pn-mono is-num">{euros(amounts.vatCents)}</td></tr>
            <tr className="is-total"><th scope="row">Total IVA incluido</th><td className="pn-mono is-num">{euros(amounts.totalCents)}</td></tr>
          </tfoot>
        </table>

        <dl className="pn-pairs pn-quote-pay">
          <div><dt>Señal al aceptar ({pct(amounts.depositBp)})</dt><dd className="pn-mono">{euros(amounts.depositCents)}</dd></div>
          <div><dt>Pendiente a la entrega</dt><dd className="pn-mono">{euros(amounts.pendingCents)}</dd></div>
        </dl>

        <section aria-labelledby="q-condiciones">
          <h3 className="pn-m" id="q-condiciones">Condiciones</h3>
          <ul className="pn-quote-terms">
            <li>Validez: {quoteValidity(null)}.</li>
            {QUOTE_TERMS.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </section>
        <footer className="pn-quote-foot pn-m">SOAPBRXND · {code} · {today}</footer>
      </article>
    </>
  );
}
