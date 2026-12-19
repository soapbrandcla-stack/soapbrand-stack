/* Vista previa del correo a un segmento con la plantilla Expediente (campaignEmail). No se envía. */
import { CAMPAIGN_FOOTER, campaignParagraphs } from '@/modules/crm/campaign';
import { senderLine } from '@/modules/mail/campaign-email';

export type PreviewSender = { name: string; address: string; email: string };

export function CampaignPreview({ subject, body, sender, segment, consent }: {
  subject: string; body: string; sender: PreviewSender; segment: string; consent: number;
}) {
  const paras = campaignParagraphs(body);
  return (
    <figure className="pn-mail" aria-label="Vista previa del correo">
      <figcaption className="pn-m">Vista previa · no se envía</figcaption>
      <div className="pn-mail-head">
        <span className="pn-mono">SOAPBRXND</span>
        <span className="pn-dim pn-xsmall">De: SOAPBRXND · {sender.email}</span>
        <span className="pn-dim pn-xsmall pn-break">Para: cada persona por separado ({consent} con permiso de «{segment}»)</span>
      </div>
      <p className="pn-mail-subject">{subject.trim() || 'Sin asunto'}</p>
      {paras.length
        ? paras.map((p, i) => <p key={i}>{p.map((line, j) => <span key={j}>{j > 0 && <br />}{line}</span>)}</p>)
        : <p className="pn-dim">Aquí sale el cuerpo del correo, en párrafos.</p>}
      <div className="pn-mail-foot pn-dim pn-xsmall">
        <p>{senderLine(sender)}</p>
        <p>{CAMPAIGN_FOOTER.why}</p>
        <p><span className="pn-mail-link">{CAMPAIGN_FOOTER.unsubscribe}</span> · {CAMPAIGN_FOOTER.unsubscribeNote}</p>
      </div>
    </figure>
  );
}
