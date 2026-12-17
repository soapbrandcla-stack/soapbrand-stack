import Link from 'next/link';
import { DropKpis, DropTimeline, SoldMeter } from '@/components/panel/DropParts';
import { Flash } from '@/components/panel/Flash';
import { shortDate } from '@/modules/crm/domain';
import { archiveDrop } from '@/modules/drops/actions';
import { canWriteDrops, dayHour, nextDrop, PHASE_CHIP, PHASE_LABEL, type DropFacts } from '@/modules/drops/domain';
import { getDrop, listDrops, dropsNow } from '@/modules/drops/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Colecciones y drops' };

type Search = { aviso?: string; error?: string };

const lavadora = (d: Pick<DropFacts, 'number'>) => `Drop ${d.number} · lavadora ${d.number}`;
const personas = (n: number) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'persona' : 'personas'}`;
const sells = (d: DropFacts) => d.phase === 'abierto' || d.phase === 'agotado' || d.phase === 'archivo';

export default async function Colecciones({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireStaff('colecciones');
  const sp = await searchParams;
  const { drops } = await listDrops();
  const write = canWriteDrops(me.role);
  const featured = nextDrop(drops, dropsNow()) ?? null;
  const detail = featured ? await getDrop(featured.slug) : null;
  const rest = drops.filter((d) => d.id !== featured?.id);
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Operación · lanzamientos</span>
          <h1>Colecciones y drops</h1>
          <p>Cada drop pasa solo por sus fases en la fecha que pongas. Tú solo tienes que sufrir.</p>
        </div>
        {write && <div className="pn-actions"><Link className="pn-btn is-main" href="/panel/colecciones/nueva">+ Nueva colección</Link></div>}
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />

      {drops.length === 0 && (
        <div className="pn-card pn-empty is-center">
          <span className="pn-pin">Lavadora vacía</span>
          <span className="pn-dim">Ni una colección. Por lo menos no hay nada que se pueda agotar.</span>
        </div>
      )}

      {featured && (
        <section className="pn-card pn-drop-hero" aria-labelledby={`drop-${featured.slug}`}>
          <div className="pn-inline is-spread">
            <div className="pn-stack">
              <span className="pn-m">{lavadora(featured)} · <span className={`pn-chip ${PHASE_CHIP[featured.phase]}`}>{PHASE_LABEL[featured.phase]}</span></span>
              <h2 id={`drop-${featured.slug}`} className="pn-pin pn-drop-title">{featured.name}</h2>
            </div>
            <div className="pn-actions">
              {featured.phase !== 'borrador' && <Link className="pn-btn" href={`/drops/${featured.slug}`}>Vista previa</Link>}
              <Link className="pn-btn" href={`/panel/colecciones/${featured.slug}#fechas`}>Editar fechas</Link>
            </div>
          </div>
          <DropTimeline drop={featured} />
          <DropKpis drop={featured} />
        </section>
      )}

      {(rest.length > 0 || detail) && (
        <div className="pn-drop-grid">
          {rest.map((d) => (
            <section key={d.id} className="pn-card pn-stack pn-gap" aria-labelledby={`drop-${d.slug}`}>
              <div className="pn-inline is-spread">
                <div className="pn-stack">
                  <span className="pn-m">{lavadora(d)}</span>
                  <h2 id={`drop-${d.slug}`} className="pn-pin pn-drop-title is-small"><Link href={`/panel/colecciones/${d.slug}`}>{d.name}</Link></h2>
                </div>
                <span className={`pn-chip ${PHASE_CHIP[d.phase]}`}>{PHASE_LABEL[d.phase]}</span>
              </div>
              {sells(d) ? <SoldMeter drop={d} /> : (
                <dl className="pn-pairs">
                  <div><dt className="pn-dim">Anuncio</dt><dd>{d.announce_at ? shortDate(d.announce_at) : 'sin fecha'}</dd></div>
                  <div><dt className="pn-dim">Abre</dt><dd>{d.opens_at ? dayHour(d.opens_at) : 'sin fecha'}</dd></div>
                  <div><dt className="pn-dim">Lista de espera</dt><dd>{personas(d.waitlist_consent)}</dd></div>
                </dl>
              )}
              <div className="pn-actions">
                <Link className="pn-btn" href={`/panel/market?estado=all&coleccion=${d.id}`}>Ver piezas</Link>
                <Link className="pn-btn" href={`/panel/colecciones/${d.slug}`}>Ficha y fechas</Link>
                {write && (d.phase === 'abierto' || d.phase === 'agotado') && (
                  <form action={archiveDrop}>
                    <input type="hidden" name="id" value={d.id} />
                    <input type="hidden" name="volver" value="lista" />
                    <button className="pn-btn" type="submit">Pasar a Archivo</button>
                  </form>
                )}
              </div>
            </section>
          ))}

          {featured && detail && (
            <section className="pn-card pn-stack pn-gap" aria-labelledby="llaves-lista">
              <div className="pn-card-head"><h2 id="llaves-lista">Llaves de acceso anticipado</h2>
                {write && <Link className="pn-btn is-small" href={`/panel/colecciones/${featured.slug}#llaves`}>Generar lote</Link>}</div>
              {detail.batches.length ? (
                <div className="pn-scroll" role="region" tabIndex={0} aria-label={`Lotes de llaves de ${featured.name} (desplazable)`}>
                  <table className="pn-t is-narrow is-nowrap">
                    <caption className="pn-sr">Lotes de llaves de {featured.name}</caption>
                    <thead><tr><th scope="col">Lote</th><th scope="col">Usos</th><th scope="col">Caduca</th><th scope="col">Canal</th></tr></thead>
                    <tbody>
                      {detail.batches.map((b) => (
                        <tr key={b.id}>
                          <th scope="row" className="pn-mono">{b.name}{b.revoked_at && <span className="pn-dim pn-xsmall"> · revocado</span>}</th>
                          <td className="pn-mono">{b.used} / {b.total}</td>
                          <td className="pn-dim">{b.expires_at ? shortDate(b.expires_at) : 'al abrir'}</td>
                          <td className="pn-dim">{b.channel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="pn-dim pn-flat">Ningún lote todavía. Las llaves no se reparten solas.</p>}
              <p className="pn-dim pn-small">Los códigos no se guardan (solo su huella): se ven una vez, al generarlos.</p>
            </section>
          )}

          {featured && (
            <section className="pn-card pn-stack pn-gap" aria-labelledby="aviso-lista">
              <h2 id="aviso-lista">Aviso a la lista de espera</h2>
              <p className="pn-flat">{personas(featured.waitlist_consent)} con consentimiento.</p>
              <p className="pn-dim pn-small">El envío real no está activo: de momento se prepara el aviso (asunto, fecha prevista y vista previa) y no sale ningún correo.</p>
              <dl className="pn-pairs">
                <div><dt className="pn-dim">Asunto</dt><dd>{featured.notice?.subject ?? 'Sin preparar'}</dd></div>
                <div><dt className="pn-dim">Fecha prevista</dt><dd>{featured.notice?.scheduled_for ? dayHour(featured.notice.scheduled_for) : 'Sin programar'}</dd></div>
              </dl>
              <div className="pn-actions"><Link className="pn-btn" href={`/panel/colecciones/${featured.slug}#aviso`}>Preparar el aviso</Link></div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
