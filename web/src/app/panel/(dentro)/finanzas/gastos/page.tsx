import Link from 'next/link';
import { PeriodNav, periodQuery } from '@/components/panel/FinanceParts';
import { Flash } from '@/components/panel/Flash';
import { euros, shortDate } from '@/modules/crm/domain';
import { deleteExpense, saveExpense } from '@/modules/finance/actions';
import { CATEGORIES, CATEGORY_LABEL, parsePeriod, type Expense } from '@/modules/finance/domain';
import { financeToday, listExpenses } from '@/modules/finance/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Gastos' };

/** «60,50» para rellenar el formulario al editar. */
const field = (cents: number) => euros(cents).replace(' €', '').replace(/\./g, '');

export default async function Gastos({ searchParams }: { searchParams: Promise<{ periodo?: string; ref?: string; editar?: string; aviso?: string; error?: string }> }) {
  await requireStaff('finanzas');
  const sp = await searchParams;
  const today = financeToday();
  const p = parsePeriod(sp.periodo, sp.ref, today);
  let list: Expense[] | null = null;
  try {
    list = await listExpenses(p);
  } catch (e) {
    console.error('panel: gastos', (e as Error).message);
  }
  const editing = sp.editar ? list?.find((x) => x.id === sp.editar) ?? null : null;
  const total = (list ?? []).reduce((a, x) => a + x.total_cents, 0), vat = (list ?? []).reduce((a, x) => a + x.vat_cents, 0);
  const q = periodQuery(p.kind, p.ref);
  const period = <><input type="hidden" name="periodo" value={p.kind} /><input type="hidden" name="ref" value={p.ref} /></>;
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href={`/panel/finanzas?${q}`}>Finanzas</Link><span aria-hidden="true">/</span><span>Gastos</span></nav>
      <header className="pn-head">
        <div>
          <h1>Gastos</h1>
          <p>Lo que cuesta tener la tienda abierta. Con IVA, como viene en la factura.</p>
        </div>
        <div className="pn-actions"><a className="pn-btn" href={`/panel/finanzas/exportar?${q}`} download>Exportar para la gestoría</a></div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <PeriodNav p={p} base="/panel/finanzas/gastos" today={today} anchor="#gastos" />
      <div className="pn-split">
        <div>
          <section className="pn-card pn-flush" id="gastos" aria-labelledby="gastos-titulo" tabIndex={-1}>
            <div className="pn-card-head pn-pad"><h2 id="gastos-titulo">Gastos · {p.label}</h2><span className="pn-m">{list ? `${list.length} ${list.length === 1 ? 'gasto' : 'gastos'}` : ''}</span></div>
            {!list ? (
              <p className="pn-note is-bad pn-pad" role="alert">No se han podido cargar los gastos. Recarga la página; si sigue, avisa.</p>
            ) : list.length ? (
              <div className="pn-scroll">
                <table className="pn-t is-pieces pn-fin-expenses" role="table" aria-labelledby="gastos-titulo">
                  <thead role="rowgroup"><tr role="row">
                    <th scope="col" role="columnheader">Concepto</th><th scope="col" role="columnheader">Fecha</th><th scope="col" role="columnheader">Categoría</th>
                    <th scope="col" role="columnheader">Proveedor</th><th scope="col" role="columnheader" className="pn-num">IVA</th><th scope="col" role="columnheader" className="pn-num">Total</th>
                  </tr></thead>
                  <tbody role="rowgroup">
                    {list.map((x) => (
                      <tr key={x.id} role="row">
                        <th scope="row" role="rowheader"><Link href={`/panel/finanzas/gastos?${q}&editar=${x.id}#gasto`}>{x.concept}</Link>{x.fixed && <> <span className="pn-chip">Fijo mensual</span></>}</th>
                        <td role="cell" className="pn-mono pn-nowrap" data-label="Fecha">{shortDate(x.spent_on)}</td>
                        <td role="cell" data-label="Categoría">{CATEGORY_LABEL[x.category] ?? x.category}</td>
                        <td role="cell" className="pn-dim" data-label="Proveedor">{x.supplier ?? '—'}</td>
                        <td role="cell" className="pn-mono pn-num" data-label="IVA">{euros(x.vat_cents)}</td>
                        <td role="cell" className="pn-mono pn-num" data-label="Total">{euros(x.total_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="pn-empty is-center">
                <span className="pn-pin">Ni un gasto</span>
                <span className="pn-dim">En {p.label} no hay nada apuntado. O vives del aire, o falta apuntarlo.</span>
              </div>
            )}
            {list && list.length > 0 && (
              <dl className="pn-pairs pn-pad pn-fin-total">
                <div><dt className="pn-dim">Base (sin IVA)</dt><dd className="pn-mono">{euros(total - vat)}</dd></div>
                <div><dt className="pn-dim">IVA soportado</dt><dd className="pn-mono">{euros(vat)}</dd></div>
                <div className="is-total"><dt>Total con IVA</dt><dd className="pn-mono">{euros(total)}</dd></div>
              </dl>
            )}
          </section>
        </div>
        <aside>
          <section className="pn-card" id="gasto" aria-labelledby="gasto-titulo" tabIndex={-1}>
            <div className="pn-card-head"><h2 id="gasto-titulo">{editing ? 'Editar gasto' : 'Nuevo gasto'}</h2>{editing && <Link className="pn-m" href={`/panel/finanzas/gastos?${q}#gasto`}>Nuevo</Link>}</div>
            {sp.editar && !editing && list && <p className="pn-note is-warn pn-gap-bottom">Ese gasto no está en {p.label}. Búscalo en su periodo.</p>}
            <form action={saveExpense} className="pn-col-form pn-gap" key={editing?.id ?? 'nuevo'}>
              {period}
              {editing && <input type="hidden" name="id" value={editing.id} />}
              <label className="pn-field"><span className="pn-m">Fecha</span><input className="pn-in" type="date" name="fecha" required defaultValue={editing?.spent_on ?? today} /></label>
              <label className="pn-field"><span className="pn-m">Concepto</span><input className="pn-in" name="concepto" required maxLength={160} defaultValue={editing?.concept} placeholder="Alquiler del estudio, Correos de diciembre…" /></label>
              <label className="pn-field"><span className="pn-m">Categoría</span>
                <select className="pn-in" name="categoria" required defaultValue={editing?.category ?? 'estudio'}>
                  {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </label>
              <div className="pn-inline">
                <label className="pn-field"><span className="pn-m">Importe con IVA (€)</span><input className="pn-in pn-mono" name="importe" inputMode="decimal" required defaultValue={editing ? field(editing.total_cents) : undefined} placeholder="60,50" /></label>
                <label className="pn-field"><span className="pn-m">IVA soportado (€)</span><input className="pn-in pn-mono" name="iva" inputMode="decimal" aria-describedby="iva-ayuda" defaultValue={editing ? field(editing.vat_cents) : undefined} placeholder="10,50" /></label>
              </div>
              <p className="pn-dim pn-small" id="iva-ayuda">Vacío = 21 % incluido en el importe. Si la factura no lleva IVA, pon 0.</p>
              <label className="pn-field"><span className="pn-m">Proveedor (opcional)</span><input className="pn-in" name="proveedor" maxLength={120} defaultValue={editing?.supplier ?? undefined} /></label>
              <label className="pn-check is-start"><input type="checkbox" name="fijo" defaultChecked={editing?.fixed ?? false} /> Fijo mensual (estudio, web, software…)</label>
              <div><button className="pn-btn is-main" type="submit">{editing ? 'Guardar cambios' : 'Apuntar gasto'}</button></div>
            </form>
          </section>
          {editing && (
            <section className="pn-card pn-confirm" id="borrar" aria-labelledby="borrar-titulo" tabIndex={-1}>
              <h2 id="borrar-titulo">Borrar este gasto</h2>
              <p className="pn-dim pn-small">Sale de las cuentas y del CSV. Queda en el registro quién lo borró y qué tenía.</p>
              <form action={deleteExpense} className="pn-col-form pn-gap">
                {period}
                <input type="hidden" name="id" value={editing.id} />
                <label className="pn-check is-start"><input type="checkbox" name="confirmar" required /> Sí, bórralo</label>
                <div><button className="pn-btn" type="submit">Borrar gasto</button></div>
              </form>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
