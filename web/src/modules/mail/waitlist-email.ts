/*
 * Correo de confirmación de «Avísame» (doble opt-in): enlace de un solo uso para
 * confirmar (48 h) y enlace de baja firmado. Lleva también las cabeceras de baja
 * con un clic (RFC 8058): el botón «Cancelar suscripción» del cliente de correo
 * hace un POST y la baja es inmediata. Texto y HTML, sin bromas.
 */
import { esc, type Mail } from './order-email';

export type WaitlistConfirm = { dropName: string; confirmUrl: string; withdrawUrl: string; oneClickUrl: string };

export function waitlistConfirmEmail(m: WaitlistConfirm): Mail & { headers: Record<string, string> } {
  const intro = `Alguien (esperamos que tú) ha pedido que le avisemos por correo cuando abra ${m.dropName}.`;
  const ask = 'Para confirmarlo, abre este enlace en las próximas 48 horas. Si no lo confirmas, no te apuntamos y borramos la petición.';
  const notMe = 'Si no has sido tú, no hagas nada: sin confirmar, no te escribiremos más.';
  const text = [
    intro, '', ask, m.confirmUrl, '', notMe, '',
    `Darte de baja de este aviso: ${m.withdrawUrl}`, '', 'SOAPBRXND · Lavandería de drops',
  ].join('\n');
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#0a0a0a;font-family:Helvetica,Arial,sans-serif;color:#e8e6e1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#111111;border:1px solid #262626">
<tr><td style="padding:14px 20px;border-bottom:1px solid #262626;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:2px">SOAPBRXND</td></tr>
<tr><td style="padding:20px">
<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${esc(intro)}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5">${esc(ask)}</p>
<p style="margin:0 0 20px"><a href="${esc(m.confirmUrl)}" style="display:inline-block;background:#ff3a2f;color:#0a0a0a;padding:12px 18px;text-decoration:none;font-weight:bold">Confirmar el aviso</a></p>
<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#b5b1a8">${esc(notMe)}</p>
<p style="margin:0;font-size:13px;color:#b5b1a8"><a href="${esc(m.withdrawUrl)}" style="color:#e8e6e1">Darme de baja de este aviso</a></p>
</td></tr></table>
<p style="font-size:12px;color:#9a968f;margin:14px 0 0">SOAPBRXND · Lavandería de drops</p>
</td></tr></table></body></html>`;
  return {
    subject: `Confirma tu aviso de ${m.dropName} · SOAPBRXND`,
    text, html,
    headers: { 'List-Unsubscribe': `<${m.oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
