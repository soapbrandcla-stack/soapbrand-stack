/*
 * Correos a segmentos de clientes (tarea 14): SOLO vista previa y borradores.
 * Reglas puras. A quién llegaría un correo: las personas del segmento (mismas
 * reglas que segmentsOf; las fichas borradas no están en ninguno) con el
 * consentimiento de comunicaciones vigente. private.campaign_audience hace lo
 * mismo en la base (test de paridad en tests/unit/db/campaigns.test.ts).
 * Nunca se enseña la lista de correos: como mucho los 5 primeros, enmascarados.
 */
import { SPACE_CLASS, textLength } from '@/modules/content/domain';
import { filterCustomers, SEGMENTS, type CustomerFacts, type Segment } from './domain';

export type CampaignSegment = Segment | 'all';

export const CAMPAIGN_MAX = { subject: 78, body: 4000 } as const;
/** Cuántos correos (enmascarados) se enseñan como mucho. */
export const SAMPLE_SIZE = 5;

export const SEND_DISABLED_TEXT = 'El envío real está desactivado en esta fase: solo vista previa.';

export const segmentOf = (v: string | null | undefined): CampaignSegment | null =>
  (SEGMENTS.find((s) => s.key === v)?.key as CampaignSegment | undefined) ?? null;
export const segmentLabel = (k: string) => SEGMENTS.find((s) => s.key === k)?.label ?? k;

export type Audience = { total: number; consent: number; excluded: number; sample: string[] };

/** «lucia.m@correo.es» → «l•••@correo.es». */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${[...email][0]}•••${email.slice(at)}`;
}

// Orden por puntos de código, igual que `order by email collate "C"` en la base.
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function audienceOf(list: CustomerFacts[], segment: CampaignSegment, now: Date = new Date()): Audience {
  const people = filterCustomers(list, segment, '', now);
  const ok = people.filter((c) => c.marketing_consent);
  return {
    total: people.length,
    consent: ok.length,
    excluded: people.length - ok.length,
    sample: ok.map((c) => c.email).sort(byCodePoint).slice(0, SAMPLE_SIZE).map(maskEmail),
  };
}

export const audienceText = (a: Audience) =>
  `${a.total} ${a.total === 1 ? 'persona' : 'personas'} del segmento · ${a.consent} con permiso para recibirlo · se excluyen ${a.excluded} sin permiso`;

// ---------------------------------------------------------------------------
// Formulario (mismos pasos que private.content_clean y las comprobaciones de admin_campaign_save)
// ---------------------------------------------------------------------------
const SPACES = new RegExp(`${SPACE_CLASS}+`, 'g');
const HTML = /<[A-Za-z/!?]|&(#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/;
const CONTROL = /[\u0001-\u0008\u000b-\u001f\u007f]/;
/** ¿Lleva etiquetas HTML o entidades? (aviso en vivo del formulario; la regla está en readCampaign y en la base). */
export const hasHtml = (s: string) => HTML.test(s);

export const cleanSubject = (raw: string) => raw.replace(/\r\n?/g, '\n').replace(SPACES, ' ').trim();
export const cleanBody = (raw: string) => raw.replace(/\r\n?/g, '\n').replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n')
  .replace(/\n{3,}/g, '\n\n').replace(/^[ \n]+|[ \n]+$/g, '');

export type CampaignError = 'campaign_segment' | 'campaign_subject' | 'campaign_body' | 'campaign_html' | 'unknown_campaign';
export type CampaignData = { segment: CampaignSegment; subject: string; body: string };

export function readCampaign(f: FormData): { ok: true; data: CampaignData } | { ok: false; error: CampaignError } {
  const segment = segmentOf(String(f.get('segmento') ?? ''));
  const subject = cleanSubject(String(f.get('asunto') ?? ''));
  const body = cleanBody(String(f.get('cuerpo') ?? ''));
  if (!segment) return { ok: false, error: 'campaign_segment' };
  if (HTML.test(subject) || HTML.test(body) || CONTROL.test(subject) || CONTROL.test(body)) return { ok: false, error: 'campaign_html' };
  if (!subject || textLength(subject) > CAMPAIGN_MAX.subject) return { ok: false, error: 'campaign_subject' };
  if (!body || textLength(body) > CAMPAIGN_MAX.body) return { ok: false, error: 'campaign_body' };
  return { ok: true, data: { segment, subject, body } };
}

/** Párrafos (separados por una línea en blanco) y, dentro, sus líneas. */
export const campaignParagraphs = (body: string): string[][] =>
  cleanBody(body).split(/\n{2,}/).filter(Boolean).map((p) => p.split('\n'));

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------
/** Pie legal del correo (sin bromas). */
export const CAMPAIGN_FOOTER = {
  why: 'Recibes este correo porque aceptaste recibir comunicaciones de SOAPBRXND.',
  unsubscribe: 'Darme de baja de estos correos',
  unsubscribeNote: 'Enlace personal: la baja es inmediata, con un clic.',
} as const;

export const CAMPAIGN_ERROR_TEXT: Record<CampaignError, string> = {
  campaign_segment: 'Elige un segmento de la lista de Clientes.',
  campaign_subject: 'El asunto no puede quedar vacío y tiene como mucho 78 caracteres.',
  campaign_body: 'El cuerpo no puede quedar vacío y tiene como mucho 4.000 caracteres.',
  campaign_html: 'Solo texto: sin etiquetas HTML (como <b> o <a>) ni códigos como &amp;.',
  unknown_campaign: 'Ese borrador ya no existe.',
};

export const CAMPAIGN_AVISO_TEXT: Record<string, string> = {
  campana_guardada: 'Borrador guardado. No se ha enviado nada.',
  campana_borrada: 'Borrador borrado. Queda apuntado en el registro.',
  prueba_demo: 'Modo demo: no se ha enviado ninguna prueba ni se ha llamado al servicio de correo. Revisa la vista previa.',
  envio_desactivado: SEND_DISABLED_TEXT,
};

/** Borrador guardado (admin_campaigns / admin_campaign). Sin correos: solo recuentos del momento en que se guardó. */
export type CampaignDraft = {
  id: string; segment: CampaignSegment; subject: string; body?: string;
  audience_total: number; audience_consent: number;
  created_at: string; created_by: string | null; updated_at: string; updated_by: string | null;
};
