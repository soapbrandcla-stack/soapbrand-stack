import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DropForm, DropKpis, DropTimeline, NoticePreview } from '@/components/panel/DropParts';
import { Flash } from '@/components/panel/Flash';
import { KeyBatchForm } from '@/components/panel/KeyBatchForm';
import { shortDate } from '@/modules/crm/domain';
import { archiveDrop, removeFromWaitlist, revokeBatch, saveNotice } from '@/modules/drops/actions';
import { canWriteDrops, dayHour, isoToMadridLocal, PHASE_CHIP, PHASE_LABEL } from '@/modules/drops/domain';
import { getDrop } from '@/modules/drops/source';
import { requireStaff } from '@/modules/panel/auth';

type Search = { aviso?: string; error?: string };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: `Colección ${(await params).slug}` };
}

const personas = (n: number) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'persona' : 'personas'}`;
const STATUS: Record<string, string> = { draft: 'Borrador', published: 'Publicada', hidden: 'Despublicada' };

export default async function Coleccion({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  const me = await requireStaff('colecciones');
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const d = await getDrop(slug);
  if (!d) notFound();
  const write = canWriteDrops(me.role);
  const visible = d.phase !== 'borrador';
  const keysAhead = Boolean(d.key_opens_at) && d.phase !== 'abierto' && d.phase !== 'agotado' && d.phase !== 'archivo';
  const subject = d.notice?.subject ?? `Abrimos ${d.name}. Lo sentimos.`;
  return (
    <>
      <nav className="pn-crumb pn-m" aria-label="Migas"><Link href="/panel/colecciones">Colecciones y drops</Link><span aria-hidden="true">/</span><span>{d.name}</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">Drop {d.number} · lavadora {d.number} · <span className={`pn-chip ${PHASE_CHIP[d.phase]}`}>{PHASE_LABEL[d.phase]}</span></span>
          <h1 className="pn-pin pn-drop-title">{d.name}</h1>
        </div>
        <div className="pn-actions">
          {visible
            ? <Link className="pn-btn" href={`/drops/${d.slug}`}>Vista previa</Link>
            : <span className="pn-dim pn-small">Sin vista previa: es un borrador.</span>}
          {write && (d.phase === 'abierto' || d.phase === 'agotado') && (
            <form action={archiveDrop}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="volver" value={d.slug} />
              <button className="pn-btn" type="submit">Pasar a Archivo</button>
            </form>
          )}
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />

      <section className="pn-card pn-stack pn-gap" aria-label="Fases y cifras">
        <DropTimeline drop={d} />
        <DropKpis drop={d} />
      </section>

      <div className="pn-split">
        <div>
          <section className="pn-card" aria-labelledby="fechas">
            <h2 id="fechas" tabIndex={-1}>Ficha y fechas</h2>
            <DropForm drop={d} canWrite={write} slugLocked={visible} />
          </section>

          <section className="pn-card pn-stack pn-gap" aria-labelledby="llaves">
            <h2 id="llaves" tabIndex={-1}>Llaves de acceso anticipado</h2>
            {d.batches.length ? (
              <div className="pn-scroll" role="region" tabIndex={0} aria-label={`Lotes de llaves de ${d.name} (desplazable)`}>
                <table className="pn-t is-keys">
                  <caption className="pn-sr">Lotes de llaves de {d.name}</caption>
                  <thead><tr><th scope="col">Lote</th><th scope="col">Usos</th><th scope="col">Caduca</th><th scope="col">Canal</th>{write && <th scope="col"><span className="pn-sr">Acciones</span></th>}</tr></thead>
                  <tbody>
                    {d.batches.map((b) => (
                      <tr key={b.id}>
                        <th scope="row" className="pn-mono">{b.name}</th>
                        <td className="pn-mono">{b.used} / {b.total}<span className="pn-dim pn-xsmall"> · {b.key_count} × {b.uses_per_key}</span></td>
                        <td className="pn-dim">{b.expires_at ? dayHour(b.expires_at) : 'al abrir'}</td>
                        <td className="pn-dim">{b.channel}</td>
                        {write && (
                          <td className="pn-num">
                            {b.revoked_at ? <span className="pn-chip">Revocado {shortDate(b.revoked_at)}</span> : (
                              <form action={revokeBatch} className="pn-revoke">
                                <input type="hidden" name="lote" value={b.id} />
                                <input type="hidden" name="volver" value={d.slug} />
                                <label className="pn-check is-start pn-xsmall"><input type="checkbox" name="confirmar" value="1" required />
                                  <span>Sí, revocar<span className="pn-sr"> el lote {b.name}</span></span></label>
                                <button className="pn-btn is-small" type="submit" aria-label={`Revocar el lote ${b.name}`}>Revocar</button>
                              </form>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pn-dim pn-flat">Ningún lote todavía. Las llaves no se reparten solas.</p>}
            <p className="pn-dim pn-small">Cada llave abre la compra de este drop durante su fase «Con llave»: 24 horas desde que se canjea o hasta que abre para todos. Los códigos no se guardan (solo su huella): se ven una vez, al generarlos.</p>
            {write && (keysAhead
              ? <KeyBatchForm dropId={d.id} slug={d.slug} defaultExpires={isoToMadridLocal(d.opens_at)} />
              : <p className="pn-dim pn-small">Para generar llaves, el drop necesita una fecha «Con llave» por delante de la apertura.</p>)}
          </section>
        </div>

        <aside>
          <section className="pn-card pn-stack pn-gap" aria-labelledby="aviso">
            <h2 id="aviso" tabIndex={-1}>Aviso a la lista de espera</h2>
            <p className="pn-flat">{personas(d.waitlist_consent)} con consentimiento{d.waitlist_total > d.waitlist_consent ? ` (de ${d.waitlist_total} apuntadas)` : ''}.</p>
            <p className="pn-note is-warn" role="note">El envío real no está activo: no sale ningún correo. Aquí se prepara el aviso y se guarda con su fecha prevista.</p>
            {write ? (
              <form action={saveNotice} className="pn-stack pn-gap">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="volver" value={d.slug} />
                <label className="pn-field"><span className="pn-m">Asunto</span>
                  <input className="pn-in" name="asunto" required maxLength={120} defaultValue={subject} /></label>
                <label className="pn-field"><span className="pn-m">Fecha prevista (hora de Madrid)</span>
                  <input className="pn-in" type="datetime-local" name="fecha" defaultValue={isoToMadridLocal(d.notice?.scheduled_for ?? d.key_opens_at ?? d.opens_at)} /></label>
                <div className="pn-actions">
                  <button className="pn-btn" type="submit" name="intencion" value="prueba" formNoValidate>Enviarme una prueba</button>
                  <button className="pn-btn is-main" type="submit" name="intencion" value="programar">Programar (guardar borrador)</button>
                </div>
              </form>
            ) : <p className="pn-dim pn-small">Asunto: {subject}</p>}
            {d.notice && <p className="pn-dim pn-small">Guardado {dayHour(d.notice.updated_at)}{d.notice.scheduled_for ? ` · previsto para el ${dayHour(d.notice.scheduled_for)}` : ' · sin fecha prevista'}.</p>}
            <NoticePreview drop={d} subject={subject} />
          </section>

          <section className="pn-card pn-stack pn-gap" aria-labelledby="exportar">
            <h2 id="exportar">Exportar lista de espera</h2>
            <p className="pn-dim pn-small">Solo quien dio su consentimiento para este drop. CSV para Excel; queda apuntado quién lo descarga.</p>
            {write && (me.demo
              ? <p className="pn-dim pn-small">En la demostración no hay lista de espera de verdad que exportar.</p>
              : <a className="pn-btn" href={`/panel/colecciones/${d.slug}/lista-de-espera`} download>Exportar CSV ({d.waitlist_consent})</a>)}
          </section>

          {write && (
            <section className="pn-card pn-stack pn-gap" aria-labelledby="quitar">
              <h2 id="quitar" tabIndex={-1}>Quitar de la lista de espera</h2>
              <p className="pn-dim pn-small">Si alguien pide salir de la lista de este drop (por correo, por teléfono…). Queda en el registro y en el historial de su ficha. Los correos ya llevan su propio enlace de baja.</p>
              <form action={removeFromWaitlist} className="pn-stack pn-gap">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="volver" value={d.slug} />
                <label className="pn-field"><span className="pn-m">Email</span>
                  <input className="pn-in" name="email" type="email" required maxLength={254} autoComplete="off" /></label>
                <label className="pn-check is-start"><input type="checkbox" name="confirmar" value="1" required /><span>Sí, quitarlo de esta lista</span></label>
                <div><button className="pn-btn" type="submit">Quitar de la lista</button></div>
              </form>
            </section>
          )}

          <section className="pn-card" aria-labelledby="piezas">
            <div className="pn-card-head"><h2 id="piezas">Piezas</h2><Link className="pn-m" href={`/panel/market?estado=all&coleccion=${d.id}`}>Ver en el Market</Link></div>
            {d.products.length ? (
              <ul className="pn-rows">{d.products.map((p) => (
                <li className="pn-row" key={p.slug}><Link className="pn-pin pn-piece-name" href={`/panel/market/${p.slug}`}>{p.name}</Link><span className="pn-chip pn-end">{STATUS[p.status] ?? p.status}</span></li>
              ))}</ul>
            ) : <p className="pn-dim pn-flat">Sin piezas. Una colección vacía es solo una idea.</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
