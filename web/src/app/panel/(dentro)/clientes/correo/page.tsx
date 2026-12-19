import Link from 'next/link';
import { CampaignComposer } from '@/components/panel/CampaignComposer';
import { Flash } from '@/components/panel/Flash';
import { dateTimeShort } from '@/modules/content/domain';
import { deleteCampaign, saveCampaign } from '@/modules/crm/campaign-actions';
import { audienceText, SEND_DISABLED_TEXT, segmentLabel, segmentOf } from '@/modules/crm/campaign';
import { SEGMENTS } from '@/modules/crm/domain';
import { getAudience, getCampaign, getQuoteCompany, listCampaigns } from '@/modules/crm/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Correo a un segmento' };

type Params = { segmento?: string; borrador?: string; aviso?: string; error?: string };

export default async function CorreoSegmento({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireStaff('clientes');
  const { segmento, borrador, aviso, error } = await searchParams;
  const draft = borrador ? await getCampaign(borrador) : null;
  const segment = draft?.segment ?? segmentOf(segmento);
  const [drafts, audience, { company }] = await Promise.all([
    listCampaigns(), segment ? getAudience(segment) : null, getQuoteCompany(),
  ]);
  const sender = {
    name: company.legalName || 'SOAPBRXND',
    address: company.address || '[PENDIENTE] domicilio (Ajustes → Empresa)',
    email: company.email || '[PENDIENTE] correo (Ajustes → Empresa)',
  };
  const label = segment ? segmentLabel(segment) : '';
  return (
    <>
      <nav aria-label="Ruta" className="pn-m pn-crumb"><Link href="/panel/clientes">Clientes</Link><span aria-hidden="true">/</span><span>Correo a un segmento</span></nav>
      <header className="pn-head">
        <div>
          <span className="pn-m">CRM · solo a quien dio permiso</span>
          <h1>Escribir a un segmento</h1>
          <p>Se prepara aquí y se guarda como borrador. No sale ningún correo.</p>
        </div>
      </header>
      <Flash aviso={aviso} error={error ?? (borrador && !draft ? 'unknown_campaign' : undefined)} />

      {!segment ? (
        <section className="pn-card pn-stack pn-gap" aria-labelledby="elegir">
          <h2 id="elegir">¿A quién escribes?</h2>
          <p className="pn-flat">Elige un segmento de Clientes. Solo le llegaría a quien tenga el consentimiento de correos vigente.</p>
          <nav className="pn-pills" aria-label="Segmentos">
            {SEGMENTS.map((s) => <Link key={s.key} className="pn-pill" href={`/panel/clientes/correo?segmento=${s.key}`}>{s.label}</Link>)}
          </nav>
        </section>
      ) : (
        <>
          <section className="pn-card pn-stack pn-gap" aria-labelledby="destinatarios">
            <div className="pn-card-head">
              <h2 id="destinatarios">A quién llegaría · {label}</h2>
              <Link className="pn-btn" href="/panel/clientes/correo">Cambiar de segmento</Link>
            </div>
            <p className="pn-flat"><strong>{audienceText(audience!)}</strong></p>
            {audience!.consent === 0
              ? <p className="pn-note is-warn" role="note">Nadie de este segmento tiene permiso para recibir correos: este no le llegaría a nadie.</p>
              : (
                <div className="pn-stack">
                  <span className="pn-m">{audience!.consent > audience!.sample.length ? `Los ${audience!.sample.length} primeros con permiso` : 'Con permiso'} (enmascarados)</span>
                  <ul className="pn-chips pn-flush pn-mail-sample" aria-label="Correos con permiso, enmascarados">
                    {audience!.sample.map((e) => <li key={e} className="pn-chip pn-mono">{e}</li>)}
                  </ul>
                </div>
              )}
            <p className="pn-dim pn-small pn-flat">Solo cuenta quien aceptó recibir comunicaciones y no lo ha retirado; las fichas borradas no cuentan. La lista completa de correos no se enseña.</p>
          </section>

          {/* key: al abrir otro borrador (solo cambia la query) el formulario se monta de nuevo y no arrastra el texto anterior. */}
          <form action={saveCampaign} key={`${draft?.id ?? 'nuevo'}-${segment}-${draft?.updated_at ?? ''}`}>
            <input type="hidden" name="segmento" value={segment} />
            {draft && <input type="hidden" name="id" value={draft.id} />}
            <CampaignComposer subject={draft?.subject ?? ''} body={draft?.body ?? ''} sender={sender} segment={label} consent={audience!.consent}>
              {draft && <p className="pn-dim pn-small pn-flat">Borrador guardado {dateTimeShort(draft.updated_at)}{draft.updated_by ? ` por ${draft.updated_by}` : ''}.</p>}
              <div className="pn-actions">
                <button className="pn-btn is-main" type="submit" name="intencion" value="guardar">Guardar borrador</button>
                {me.demo && <button className="pn-btn" type="submit" name="intencion" value="prueba" formNoValidate>Enviarme una prueba</button>}
                <button className="pn-btn" type="button" disabled aria-describedby="envio-off">Enviar</button>
              </div>
              <p id="envio-off" className="pn-note is-warn">{SEND_DISABLED_TEXT}</p>
            </CampaignComposer>
          </form>
        </>
      )}

      <section className="pn-card pn-stack pn-gap" aria-labelledby="borradores">
        <h2 id="borradores">Borradores guardados</h2>
        {drafts.length ? (
          <div className="pn-scroll">
            <table className="pn-t" aria-labelledby="borradores">
              <thead><tr>
                <th scope="col">Asunto</th><th scope="col">Segmento</th><th scope="col">Con permiso al guardarlo</th>
                <th scope="col">Guardado</th><th scope="col"><span className="pn-sr">Acciones</span></th>
              </tr></thead>
              <tbody>
                {drafts.map((d) => (
                  <tr key={d.id}>
                    <th scope="row"><Link href={`/panel/clientes/correo?borrador=${d.id}`}>{d.subject}</Link></th>
                    <td className="pn-dim">{segmentLabel(d.segment)}</td>
                    <td className="pn-mono">{d.audience_consent} de {d.audience_total}</td>
                    <td className="pn-dim">{dateTimeShort(d.updated_at)}{d.updated_by ? ` · ${d.updated_by}` : ''}</td>
                    <td>
                      <form action={deleteCampaign}>
                        <input type="hidden" name="id" value={d.id} />
                        {segment && <input type="hidden" name="segmento" value={segment} />}
                        <button className="pn-btn" type="submit" aria-label={`Borrar el borrador «${d.subject}»`}>Borrar</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pn-empty"><span className="pn-pin">Nada guardado</span><span className="pn-dim">Ningún borrador todavía.{me.demo ? ' En la demo no se guarda ninguno.' : ''}</span></div>
        )}
      </section>
    </>
  );
}
