/* Solicitud de custom: validación pura y correo para la tienda. */

export type CustomRequest = { nombre: string; email: string; tipo: string; texto: string; presupuesto: string };
export type CustomResult = { ok: true; data: CustomRequest } | { ok: false; error: 'email' | 'texto' | 'largo' };

export const TIPOS_CUSTOM = ['Prenda a medida', 'Pieza para un evento', 'Arreglo de una pieza mía', 'Diseño gráfico', 'Newsletter / contraseña de drops', 'Otra cosa'] as const;

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function readCustom(form: FormData): CustomRequest {
  return {
    nombre: clean(form.get('nombre'), 120),
    email: clean(form.get('email'), 200).toLowerCase(),
    tipo: clean(form.get('tipo'), 80),
    texto: String(form.get('texto') ?? '').trim().slice(0, 4001),
    presupuesto: clean(form.get('presupuesto'), 60),
  };
}

export function validateCustom(r: CustomRequest): CustomResult {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.email)) return { ok: false, error: 'email' };
  if (r.texto.length < 10) return { ok: false, error: 'texto' };
  if (r.texto.length > 4000) return { ok: false, error: 'largo' };
  return { ok: true, data: r };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function customMail(r: CustomRequest): { subject: string; html: string; text: string } {
  const rows: [string, string][] = [['Nombre', r.nombre || '—'], ['Email', r.email], ['Tipo', r.tipo || '—'], ['Presupuesto', r.presupuesto || '—']];
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${r.texto}`;
  const html = `<table>${rows.map(([k, v]) => `<tr><th align="left">${k}</th><td>${esc(v)}</td></tr>`).join('')}</table><p style="white-space:pre-wrap">${esc(r.texto)}</p>`;
  return { subject: `Custom: ${r.tipo || 'solicitud'} · ${r.nombre || r.email}`, html, text };
}
