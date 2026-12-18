/* Piezas de Finanzas (12): selector de periodo por enlace (sin JS) e importes redondeados al euro. */
import Link from 'next/link';
import { euros } from '@/modules/crm/domain';
import { parsePeriod, type Period, type PeriodKind } from '@/modules/finance/domain';

/** Importe para leer de un vistazo: al euro («4.870 €»). El CSV lleva los céntimos. */
export const eur = (cents: number) => euros(Math.round(cents / 100) * 100);

export const periodQuery = (kind: PeriodKind, ref: string) => `periodo=${kind}&ref=${ref}`;

/** Mes / trimestre / año (del mismo mes de referencia) y «‹ anterior · siguiente ›». */
export function PeriodNav({ p, base, today, anchor = '' }: { p: Period; base: string; today: string; anchor?: string }) {
  const kinds: PeriodKind[] = ['mes', 'trimestre', 'anio'];
  const href = (kind: PeriodKind, ref: string) => `${base}?${periodQuery(kind, ref)}${anchor}`;
  return (
    <div className="pn-fin-period">
      <nav className="pn-pills" aria-label="Periodo">
        {kinds.map((k) => {
          const x = k === p.kind ? p : parsePeriod(k, p.ref, today);
          return <Link key={k} className="pn-pill" href={href(k, p.ref)} aria-current={k === p.kind ? 'true' : undefined}>{x.pill}</Link>;
        })}
      </nav>
      <nav className="pn-fin-steps pn-m" aria-label="Cambiar de periodo">
        {p.prevRef ? <Link href={href(p.kind, p.prevRef)}>‹ {parsePeriod(p.kind, p.prevRef, today).pill}</Link> : <span aria-hidden="true" />}
        <span>{p.label}{p.inProgress ? ' · en curso' : ''}</span>
        {p.nextRef ? <Link href={href(p.kind, p.nextRef)}>{parsePeriod(p.kind, p.nextRef, today).pill} ›</Link> : <span aria-hidden="true" />}
      </nav>
    </div>
  );
}
