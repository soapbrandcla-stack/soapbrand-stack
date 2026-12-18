/* Formulario de una sección de Contenido web → textos para admin_content_save. Puro y probado. */
import { validateText, type ContentError, type ContentSection } from './domain';

export type SectionResult = { ok: true; data: { key: string; value: string }[] } | { ok: false; error: ContentError; key: string };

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
