/* Formulario de una sección de Contenido web → textos para admin_content_save_section. Puro y probado. */
import { cleanText, sectionView, validateText, type ContentError, type ContentRow, type ContentSection } from './domain';

export type SectionResult = { ok: true; data: { key: string; value: string }[] } | { ok: false; error: ContentError; key: string };

/** Nombre del campo oculto con lo que había en la caja al abrir la página. */
export const seenName = (key: string) => `antes:${key}`;

/** Solo los campos editables de la sección que vienen en el formulario (cada caja se llama como su clave). */
export function readSection(f: FormData, section: ContentSection): SectionResult {
  const data: { key: string; value: string }[] = [];
  for (const field of section.fields) {
    if (field.readOnly) continue;
    const raw = f.get(field.key);
    if (typeof raw !== 'string') continue;
    const r = validateText(field.key, raw);
    if (!r.ok) return { ok: false, error: r.error, key: field.key };
    data.push({ key: field.key, value: r.value });
  }
  return { ok: true, data };
}

/** Un campo para admin_content_save_section: «expected» es lo guardado ahora (borrador o publicado; null = nada). */
export type SaveItem = { key: string; value: string; expected: string | null };
export type SavePlan = { ok: true; items: SaveItem[] } | { ok: false; error: ContentError | 'content_conflict'; key: string };

/**
 * Qué guardar del formulario. Solo los campos que quien edita ha cambiado,
 * comparados con lo que vio en la caja (campo oculto «antes:<clave>»), no con
 * lo que hay ahora en la base: así no se pisa el borrador que otra persona
 * guardó en un campo que aquí nadie tocó. Si un campo cambiado ya no es lo que
 * vio (alguien lo cambió mientras editaba), content_conflict con su clave. Cada
 * campo lleva lo guardado ahora como «expected» para que la base lo vuelva a
 * comprobar en la misma transacción. Sin el campo oculto, se compara con lo de ahora.
 */
export function planSave(f: FormData, section: ContentSection, rows: ContentRow[]): SavePlan {
  const r = readSection(f, section);
  if (!r.ok) return r;
  const now = new Map(sectionView(section, rows).fields.map((x) => [x.key, x.value]));
  const stored = new Map(rows.map((x) => [x.key, x.draft ?? x.published]));
  const items: SaveItem[] = [];
  for (const x of r.data) {
    const current = now.get(x.key)!;
    const raw = f.get(seenName(x.key));
    const seen = typeof raw === 'string' ? cleanText(x.key, raw) : current;
    if (x.value === seen || x.value === current) continue;
    if (seen !== current) return { ok: false, error: 'content_conflict', key: x.key };
    items.push({ ...x, expected: stored.get(x.key) ?? null });
  }
  return { ok: true, items };
}
