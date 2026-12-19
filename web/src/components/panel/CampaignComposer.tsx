'use client';
/*
 * Asunto y cuerpo del correo a un segmento con la vista previa al lado (móvil:
 * debajo), que se actualiza al escribir. Sin JavaScript, el formulario funciona
 * igual y la vista previa enseña lo guardado. Nada de esto envía correos.
 */
import { useState, type ReactNode } from 'react';
import { CAMPAIGN_MAX, hasHtml } from '@/modules/crm/campaign';
import { CampaignPreview, type PreviewSender } from './CampaignPreview';

const count = (s: string) => [...s].length;

export function CampaignComposer({ subject: s0, body: b0, sender, segment, consent, children }: {
  subject: string; body: string; sender: PreviewSender; segment: string; consent: number; children: ReactNode;
}) {
  const [subject, setSubject] = useState(s0);
  const [body, setBody] = useState(b0);
  const html = hasHtml(subject) || hasHtml(body);
  return (
    <div className="pn-split pn-compose">
      <div className="pn-card pn-stack pn-gap">
        <h2 id="escribir">Escribir</h2>
        <label className="pn-field"><span className="pn-m">Asunto</span>
          <input className="pn-in" name="asunto" required maxLength={CAMPAIGN_MAX.subject} defaultValue={s0}
            aria-describedby="asunto-ayuda" onChange={(e) => setSubject(e.target.value)} />
          <span id="asunto-ayuda" className="pn-dim pn-xsmall">Como mucho {CAMPAIGN_MAX.subject} caracteres · {count(subject)}/{CAMPAIGN_MAX.subject}</span>
        </label>
        <label className="pn-field"><span className="pn-m">Cuerpo (texto plano)</span>
          <textarea className="pn-in pn-mail-body" name="cuerpo" required maxLength={CAMPAIGN_MAX.body} rows={12} defaultValue={b0}
            aria-describedby="cuerpo-ayuda" onChange={(e) => setBody(e.target.value)} />
          <span id="cuerpo-ayuda" className="pn-dim pn-xsmall">Sin HTML. Una línea en blanco separa párrafos. Como mucho 4.000 caracteres · {count(body)}/{CAMPAIGN_MAX.body}</span>
        </label>
        {html && <p className="pn-note is-bad" role="alert">Solo texto: sin etiquetas HTML (como &lt;b&gt; o &lt;a&gt;) ni códigos como &amp;amp;. Así no se guarda.</p>}
        {children}
      </div>
      <aside aria-label="Vista previa">
        <CampaignPreview subject={subject} body={body} sender={sender} segment={segment} consent={consent} />
      </aside>
    </div>
  );
}
