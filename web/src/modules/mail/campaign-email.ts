/*
 * Correo a un segmento de clientes con la plantilla Expediente de los correos
 * de la tienda (la misma que la confirmación de la lista de espera): texto y
 * HTML, pie legal con quién envía, por qué lo recibe y enlace de baja personal,
 * más las cabeceras de baja con un clic (RFC 8058).
 * HOY NO SE ENVÍA: el panel solo enseña la vista previa (ver CampaignPreview).
 */
import { CAMPAIGN_FOOTER, campaignParagraphs } from '@/modules/crm/campaign';
import { esc, type Mail } from './order-email';

export type CampaignMail = {
  subject: string; body: string;
  sender: { name: string; address: string };
  unsubscribeUrl: string; oneClickUrl: string;
};

export const senderLine = (s: CampaignMail['sender']) => `Te escribe ${s.name || 'SOAPBRXND'}${s.address ? ` · ${s.address}` : ''}.`;

export function campaignEmail(m: CampaignMail): Mail & { headers: Record<string, string> } {
  const paras = campaignParagraphs(m.body);
  const text = [
    ...paras.map((p) => p.join('\n')).flatMap((p) => [p, '']),
    '—', senderLine(m.sender), CAMPAIGN_FOOTER.why, `${CAMPAIGN_FOOTER.unsubscribe}: ${m.unsubscribeUrl}`,
  ].join('\n');
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#0a0a0a;font-family:Helvetica,Arial,sans-serif;color:#e8e6e1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#111111;border:1px solid #262626">
<tr><td style="padding:14px 20px;border-bottom:1px solid #262626;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:2px">SOAPBRXND</td></tr>
<tr><td style="padding:20px">
${paras.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${p.map(esc).join('<br>')}</p>`).join('\n')}
</td></tr>
<tr><td style="padding:14px 20px;border-top:1px solid #262626;font-size:13px;line-height:1.5;color:#b5b1a8">
<p style="margin:0 0 6px">${esc(senderLine(m.sender))}</p>
<p style="margin:0 0 6px">${esc(CAMPAIGN_FOOTER.why)}</p>
<p style="margin:0"><a href="${esc(m.unsubscribeUrl)}" style="color:#e8e6e1">${esc(CAMPAIGN_FOOTER.unsubscribe)}</a></p>
</td></tr></table>
<p style="font-size:12px;color:#9a968f;margin:14px 0 0">SOAPBRXND · Lavandería de drops</p>
</td></tr></table></body></html>`;
  return {
    subject: m.subject, text, html,
    headers: { 'List-Unsubscribe': `<${m.oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
