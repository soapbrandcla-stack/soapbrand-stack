/* Solicitud de custom: lectura, validación, envío (guardar + avisar) y correo para la tienda. Puro y probado. */
import { EMAIL_RE } from '@/lib/email';

export type CustomRequest = { nombre: string; email: string; tipo: string; texto: string; presupuesto: string };
export type CustomError = 'email' | 'texto' | 'largo' | 'tipo' | 'campos';
export type CustomResult = { ok: true; data: CustomRequest } | { ok: false; error: CustomError };

/** Lista cerrada: la misma que private.custom_types() en la base (un test lo comprueba). */
export const TIPOS_CUSTOM = ['Prenda a medida', 'Pieza para un evento', 'Arreglo de una pieza mía', 'Diseño gráfico', 'Newsletter / contraseña de drops', 'Otra cosa'] as const;

/** Tamaños máximos (también en customs_request_submit). */
export const MAX = { nombre: 120, email: 254, presupuesto: 60, texto: 4000 } as const;

// Se lee un carácter de más para poder decir «demasiado largo» en vez de cortar sin avisar.
const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max + 1);

export function readCustom(form: FormData): CustomRequest {
  return {
    nombre: clean(form.get('nombre'), MAX.nombre),
    email: clean(form.get('email'), MAX.email).toLowerCase(),
    tipo: clean(form.get('tipo'), 80),
    texto: String(form.get('texto') ?? '').trim().slice(0, MAX.texto + 1),
    presupuesto: clean(form.get('presupuesto'), MAX.presupuesto),
  };
}

export function validateCustom(r: CustomRequest): CustomResult {
  if (r.email.length > MAX.email || !EMAIL_RE.test(r.email)) return { ok: false, error: 'email' };
  if (r.tipo && !(TIPOS_CUSTOM as readonly string[]).includes(r.tipo)) return { ok: false, error: 'tipo' };
  if (r.nombre.length > MAX.nombre || r.presupuesto.length > MAX.presupuesto) return { ok: false, error: 'campos' };
  if (r.texto.length < 10) return { ok: false, error: 'texto' };
  if (r.texto.length > MAX.texto) return { ok: false, error: 'largo' };
  return { ok: true, data: r };
}

export type CustomOutcome = 'enviado' | `error_${CustomError}` | 'error_limite' | 'error_correo';

/**
 * Del formulario al CRM y al buzón. El campo trampa («web») lleno se da por
 * enviado sin hacer nada. Si la base frena el envío (rate_limited), tampoco se
 * manda el correo. Si no, basta con que una de las dos cosas funcione.
 */
export async function processCustom(form: FormData, deps: {
  save: ((data: CustomRequest) => Promise<void>) | null;
  mail: ((m: { subject: string; html: string; text: string }) => Promise<void>) | null;
}): Promise<CustomOutcome> {
  if (String(form.get('web') ?? '') !== '') return 'enviado';
  const r = validateCustom(readCustom(form));
  if (!r.ok) return `error_${r.error}`;

  let saved = false;
  if (deps.save) {
    try {
      await deps.save(r.data);
      saved = true;
    } catch (e) {
      if (e instanceof Error && e.message === 'rate_limited') return 'error_limite';
      console.error('customs: no se pudo guardar en el CRM', e);
    }
  }
  let mailed = false;
  if (deps.mail) {
    try {
      await deps.mail(customMail(r.data));
      mailed = true;
    } catch (e) {
      console.error('customs: no se pudo enviar', e);
    }
  }
  return saved || mailed ? 'enviado' : 'error_correo';
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function customMail(r: CustomRequest): { subject: string; html: string; text: string } {
  const rows: [string, string][] = [['Nombre', r.nombre || '—'], ['Email', r.email], ['Tipo', r.tipo || '—'], ['Presupuesto', r.presupuesto || '—']];
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${r.texto}`;
  const html = `<table>${rows.map(([k, v]) => `<tr><th align="left">${k}</th><td>${esc(v)}</td></tr>`).join('')}</table><p style="white-space:pre-wrap">${esc(r.texto)}</p>`;
  return { subject: `Custom: ${r.tipo || 'solicitud'} · ${r.nombre || r.email}`, html, text };
}
