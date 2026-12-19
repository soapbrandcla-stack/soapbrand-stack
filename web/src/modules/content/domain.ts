/*
 * Contenido web (pantalla 13 del diseño, Contenido.dc.html): los textos de la
 * tienda que se cambian desde el panel sin tocar código. Puro y probado.
 *
 *   - Lista CERRADA de claves «sección.campo». La misma lista, con sus límites,
 *     está en SQL (private.content_spec, 20261218100000_panel_contenido.sql) y una
 *     prueba comprueba que coinciden.
 *   - Valor por defecto (fallback) = el texto que la tienda tenía en el código.
 *     Mientras un campo no se publique (o si Supabase no está o falla), la tienda
 *     pinta ese. Por eso la tienda no cambia de aspecto.
 *   - Reglas: solo texto plano (sin etiquetas HTML ni entidades; React lo escapa
 *     igualmente al pintar), recorte de espacios, límite de caracteres y no vacío
 *     si el campo es obligatorio.
 *   - El eslogan del neón es de solo lectura (es un SVG) y los legales no se
 *     editan aquí: viven en el código y los revisa la gestoría.
 */
import { ESLOGAN } from '@/data/expediente';
import { COLECCIONES } from '@/data/colecciones';
import { ago, madrid, shortDate } from '@/modules/crm/domain';

export type SectionId = 'portada' | 'colecciones' | 'bio' | 'grafico' | 'archivo' | 'customs' | 'micro' | 'legal';

export type ContentField = {
  key: string;
  label: string;
  hint: string;
  fallback: string;
  max: number;
  required: boolean;
  /** Admite párrafos (separados por una línea en blanco). */
  multiline: boolean;
  /** Se enseña pero no se edita (el neón). */
  readOnly?: boolean;
  /** Aviso fijo encima del campo. */
  warning?: string;
};

export type ContentSection = {
  id: SectionId;
  label: string;
  title: string;
  /** Página de la tienda donde sale («Ver la web»). */
  href: string;
  fields: ContentField[];
  /** Solo Legales: las páginas, que no se editan aquí. */
  legal?: { label: string; href: string }[];
};

const resumen = (slug: string) => COLECCIONES.find((c) => c.slug === slug)?.resumen ?? '';

const f = (key: string, label: string, hint: string, fallback: string, max: number, required: boolean, extra: Partial<ContentField> = {}): ContentField =>
  ({ key, label, hint, fallback, max, required, multiline: false, ...extra });

export const CONTENT_SECTIONS: ContentSection[] = [
  { id: 'portada', label: 'Portada', title: 'Portada', href: '/', fields: [
    f('portada.eslogan', 'Eslogan del neón', 'Es un SVG: cambiarlo pide un neón nuevo.', ESLOGAN, ESLOGAN.length, true, { readOnly: true }),
    f('portada.entrada', 'Texto de entrada', 'Máx. 140 caracteres.', 'Piezas únicas o de pocas unidades. Sin reposición, sin ganas. Cuando se acaban, se archivan.', 140, false),
    f('portada.boton', 'Botón principal', 'Lleva al Market.', 'Ver lo que queda', 40, true),
  ] },
  { id: 'colecciones', label: 'Colecciones', title: 'Colecciones', href: '/colecciones', fields: [
    f('colecciones.organic-fusion', 'Intro de Organic Fusion', 'Se muestra bajo el nombre en Pinyon.', resumen('organic-fusion'), 300, false),
    f('colecciones.sweet-temptation', 'Intro de Sweet Temptation', 'Visible desde el anuncio del drop.', resumen('sweet-temptation'), 300, false),
  ] },
  { id: 'bio', label: 'Biografía', title: 'Biografía', href: '/biografia', fields: [
    f('bio.quienes', 'Quiénes somos', 'Tono ácido, datos reales.', [
      'SOAPBRXND es una marca de ropa hecha a mano, con diseños por encargo para eventos y piezas que ya han llevado famosos. Cada prenda sale de un taller pequeño y de una persona que la odia un poco más cada hora que pasa cosiéndola.',
      '[BIOGRAFÍA PENDIENTE: nombre, de dónde viene, cómo empezó y con quién ha trabajado. Cuéntamela y la escribo con el mismo tono.]',
    ].join('\n\n'), 1500, false, { multiline: true }),
  ] },
  { id: 'grafico', label: 'Diseño gráfico', title: 'Diseño gráfico', href: '/grafico', fields: [
    f('grafico.intro', 'Intro', 'Acompaña a la galería de trabajos.', 'Logos, lettering, carteles, vídeos y publicidad. Hechos cobrando poco y durmiendo menos.', 300, false),
  ] },
  { id: 'archivo', label: 'Archivo', title: 'Archivo', href: '/archivo', fields: [
    f('archivo.intro', 'Intro', 'Las piezas agotadas entran solas.', 'Todo lo que hice, lo que vendí y lo que me arrepiento de haber cosido. Que es casi todo. Lo vendido se archiva solo.', 300, false),
  ] },
  { id: 'customs', label: 'Customs', title: 'Customs', href: '/customs', fields: [
    f('customs.llamada', 'Llamada a encargar', 'El formulario crea una solicitud en Customs.', 'Prendas a medida, piezas para eventos, arreglos y diseño gráfico. Cuéntame qué quieres y te contesto con precio y plazo. Si es para ayer, la respuesta es no.', 400, false),
    f('customs.enviado', 'Tras enviar', 'Confirmación en pantalla.', 'Recibido. Lo leeré cuando me recupere. Te escribo a tu email.', 200, true),
  ] },
  { id: 'micro', label: 'Botones y errores', title: 'Botones, errores y vacíos', href: '/bolsa', fields: [
    f('micro.bolsa-vacia', 'Bolsa vacía', 'Puede llevar humor.', 'Todavía no hay nada dentro.', 160, true),
    f('micro.404', 'Error 404', 'Puede llevar humor.', 'Esa página no existe o su drop todavía no se ha anunciado.', 160, true),
    f('micro.pago', 'Error de pago', 'Pago: siempre claro y sin bromas.', 'No hemos podido empezar el pago. Inténtalo de nuevo en un momento.', 240, true,
      { warning: 'Pago: siempre claro y sin bromas' }),
  ] },
  { id: 'legal', label: 'Legales', title: 'Legales', href: '/legal/condiciones', fields: [], legal: [
    { label: 'Condiciones de venta', href: '/legal/condiciones' },
    { label: 'Devoluciones', href: '/legal/devoluciones' },
    { label: 'Envíos', href: '/legal/envios' },
    { label: 'Privacidad', href: '/legal/privacidad' },
    { label: 'Cookies', href: '/legal/cookies' },
    { label: 'Aviso legal', href: '/legal/aviso-legal' },
  ] },
];

export const CONTENT_FIELDS: ContentField[] = CONTENT_SECTIONS.flatMap((s) => s.fields);
export const EDITABLE_KEYS: string[] = CONTENT_FIELDS.filter((x) => !x.readOnly).map((x) => x.key);

export const sectionOf = (id: SectionId): ContentSection => CONTENT_SECTIONS.find((s) => s.id === id)!;
export const parseSection = (v: string | undefined | null): ContentSection => CONTENT_SECTIONS.find((s) => s.id === v) ?? CONTENT_SECTIONS[0]!;
export const fieldOf = (key: string): ContentField | undefined => CONTENT_FIELDS.find((x) => x.key === key);
const editable = (key: string) => {
  const x = fieldOf(key);
  return x && !x.readOnly ? x : undefined;
};

/** Caracteres como los cuenta Postgres (char_length): por letra, no por unidad UTF-16. */
export const textLength = (s: string) => [...s].length;

/**
 * Espacios que se recortan en los campos de una línea: los mismos que `\s` de
 * JavaScript, escritos uno a uno porque el `\s` de Postgres depende de la
 * configuración regional (en C no incluye, por ejemplo, el espacio duro U+00A0).
 * La misma clase, letra a letra, está en private.content_clean (SQL); una prueba
 * pasa el mismo corpus por los dos lados.
 */
export const SPACE_CLASS = '[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]';
const SPACES = new RegExp(`${SPACE_CLASS}+`, 'g');

/**
 * Recorte de espacios. Una línea: todo espacio seguido (también saltos) queda en
 * uno y se recortan los bordes. Varios párrafos: igual dentro de cada línea, como
 * mucho una línea en blanco entre párrafos. Mismo orden de pasos en SQL (private.content_clean).
 */
export function cleanText(key: string, raw: string): string {
  const s = raw.replace(/\r\n?/g, '\n');
  if (!fieldOf(key)?.multiline) return s.replace(SPACES, ' ').trim();
  return s.replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^[ \n]+|[ \n]+$/g, '');
}

// Etiquetas (<b>, </p>, <!--, <?xml) y entidades (&amp; &#60; &#x3c;). Un «<» o un «&» sueltos valen.
const HTML = /<[A-Za-z/!?]|&(#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/;
// Caracteres de control (menos el salto de línea, que ya viene limpio).
const CONTROL = /[\u0001-\u0008\u000b-\u001f\u007f]/;

export type ContentError = 'unknown_content' | 'content_html' | 'content_too_long' | 'content_required';

/** Lo que lee quien edita para cada error de Contenido (aviso de arriba y aviso bajo la caja). Un solo sitio. */
export const CONTENT_ERROR_TEXT: Record<ContentError | 'nothing_to_publish' | 'unknown_version' | 'content_conflict', string> = {
  unknown_content: 'Ese texto no se cambia desde aquí.',
  content_html: 'Solo texto: sin etiquetas HTML (como <b> o <a>) ni códigos como &amp;.',
  content_too_long: 'Texto demasiado largo para ese sitio. El máximo está debajo de la caja.',
  content_required: 'Ese texto no puede quedar vacío.',
  nothing_to_publish: 'No hay borradores que publicar en esta sección.',
  unknown_version: 'Esa versión ya no está en el historial.',
  content_conflict: 'Mientras editabas, alguien cambió este texto. No se ha guardado nada para no pisar su cambio: mira lo que hay ahora y vuelve a escribir lo tuyo.',
};
export type TextResult = { ok: true; value: string } | { ok: false; error: ContentError };

export function validateText(key: string, raw: string): TextResult {
  const field = editable(key);
  if (!field) return { ok: false, error: 'unknown_content' };
  const value = cleanText(key, raw);
  if (HTML.test(value) || CONTROL.test(value)) return { ok: false, error: 'content_html' };
  if (textLength(value) > field.max) return { ok: false, error: 'content_too_long' };
  if (field.required && !value) return { ok: false, error: 'content_required' };
  return { ok: true, value };
}

export type SiteTexts = Record<string, string>;

/** Textos que pinta la tienda: lo publicado que siga cumpliendo las reglas y, si no, el del código. */
export function mergeTexts(published: Record<string, unknown> | null | undefined): SiteTexts {
  const out: SiteTexts = Object.fromEntries(CONTENT_FIELDS.map((x) => [x.key, x.fallback]));
  for (const [key, v] of Object.entries(published ?? {})) {
    if (typeof v !== 'string') continue;
    const r = validateText(key, v);
    if (r.ok && r.value === v) out[key] = v;
  }
  return out;
}

export const paragraphs = (s: string) => s.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

// ---------- panel ----------

/** Una fila de admin_content (nombres, no ids, de quién guardó). */
export type ContentRow = {
  key: string;
  published: string | null;
  draft: string | null;
  published_at: string | null;
  published_by: string | null;
  draft_at: string | null;
  draft_by: string | null;
};

export type FieldView = ContentField & {
  /** Lo que va en la caja: el borrador si lo hay, si no lo que sale en la web. */
  value: string;
  /** Lo que sale hoy en la web. */
  live: string;
  draft: boolean;
  publishedAt: string | null;
  publishedBy: string | null;
  draftAt: string | null;
  draftBy: string | null;
};

export type SectionView = {
  section: ContentSection;
  state: { label: string; tone: 'ok' | 'warn' };
  drafts: number;
  fields: FieldView[];
};

export function sectionView(section: ContentSection, rows: ContentRow[]): SectionView {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const fields = section.fields.map((x): FieldView => {
    const r = x.readOnly ? undefined : byKey.get(x.key);
    const live = r?.published ?? x.fallback;
    const draft = r?.draft != null;
    return { ...x, value: draft ? r!.draft! : live, live, draft, publishedAt: r?.published_at ?? null, publishedBy: r?.published_by ?? null,
      draftAt: r?.draft_at ?? null, draftBy: r?.draft_by ?? null };
  });
  const drafts = fields.filter((x) => x.draft).length;
  const state = section.legal ? { label: 'Sin bromas', tone: 'warn' as const }
    : drafts ? { label: 'Borrador sin publicar', tone: 'warn' as const } : { label: 'Publicado', tone: 'ok' as const };
  return { section, state, drafts, fields };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Cuándo se cambió» (menú de secciones): lo último publicado o guardado. */
export function sectionWhen(section: ContentSection, rows: ContentRow[], now: Date = new Date()): string {
  if (section.legal) return 'Fuera del panel';
  const keys = new Set(section.fields.map((x) => x.key));
  const last = rows.filter((r) => keys.has(r.key)).flatMap((r) => [r.published_at, r.draft_at]).filter((x): x is string => !!x).sort().at(-1);
  return last ? capital(ago(last, now)) : 'Sin cambios';
}

/** Una entrada del historial (private.audit). */
export type HistoryEntry = {
  id: number;
  at: string;
  who: string | null;
  action: 'content_draft' | 'content_publish' | 'content_revert';
  key: string;
  before: string | null;
  after: string | null;
};

export const ACTION_LABEL: Record<HistoryEntry['action'], string> = {
  content_draft: 'Borrador', content_publish: 'Publicado', content_revert: 'Vuelta a una versión',
};

/** «18 dic, 09:05» en hora de Madrid (historial). */
export function dateTimeShort(iso: string): string {
  const m = madrid(new Date(iso));
  return `${shortDate(iso)}, ${String(m.hour).padStart(2, '0')}:${String(m.minute).padStart(2, '0')}`;
}
