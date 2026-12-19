import { describe, expect, it } from 'vitest';
import { customMail, processCustom, readCustom, TIPOS_CUSTOM, validateCustom } from '@/modules/customs/form';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe('solicitud de custom', () => {
  it('pide un email válido', () => {
    expect(validateCustom(readCustom(form({ email: 'nope', texto: 'Una chaqueta con estrellas' })))).toEqual({ ok: false, error: 'email' });
  });
  it('pide contar algo', () => {
    expect(validateCustom(readCustom(form({ email: 'a@b.es', texto: 'hola' })))).toEqual({ ok: false, error: 'texto' });
  });
  it('acepta una solicitud correcta y limpia espacios', () => {
    const r = validateCustom(readCustom(form({ nombre: '  Ana   P ', email: ' Ana@Mail.COM ', texto: 'Una chaqueta con estrellas rojas', tipo: 'Prenda a medida' })));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.data.nombre).toBe('Ana P'); expect(r.data.email).toBe('ana@mail.com'); }
  });
  it('el correo escapa el HTML', () => {
    const m = customMail({ nombre: '<b>x</b>', email: 'a@b.es', tipo: '', texto: '<script>alert(1)</script> chaqueta', presupuesto: '' });
    expect(m.html.includes('<script>')).toBe(false);
    expect(m.text.includes('chaqueta')).toBe(true);
  });
  it('el tipo tiene que ser uno de la lista (o ninguno)', () => {
    expect(validateCustom(readCustom(form({ email: 'a@b.es', texto: 'Una chaqueta con estrellas', tipo: 'URGENTE llama al 806' })))).toEqual({ ok: false, error: 'tipo' });
    expect(validateCustom(readCustom(form({ email: 'a@b.es', texto: 'Una chaqueta con estrellas', tipo: '' }))).ok).toBe(true);
    for (const t of TIPOS_CUSTOM) expect(validateCustom(readCustom(form({ email: 'a@b.es', texto: 'Una chaqueta con estrellas', tipo: t }))).ok).toBe(true);
  });
  it('rechaza campos demasiado largos en vez de cortarlos sin avisar', () => {
    const ok = { email: 'a@b.es', texto: 'Una chaqueta con estrellas' };
    expect(validateCustom(readCustom(form({ ...ok, nombre: 'x'.repeat(121) })))).toEqual({ ok: false, error: 'campos' });
    expect(validateCustom(readCustom(form({ ...ok, presupuesto: '9'.repeat(61) })))).toEqual({ ok: false, error: 'campos' });
    expect(validateCustom(readCustom(form({ ...ok, email: 'a'.repeat(250) + '@b.es' })))).toEqual({ ok: false, error: 'email' });
    expect(validateCustom(readCustom(form({ ...ok, texto: 'x'.repeat(4001) })))).toEqual({ ok: false, error: 'largo' });
    expect(validateCustom(readCustom(form({ ...ok, nombre: 'x'.repeat(120), presupuesto: '9'.repeat(60) }))).ok).toBe(true);
  });
});

describe('enviar la solicitud', () => {
  const ok = { email: 'a@b.es', texto: 'Una chaqueta con estrellas' };
  const deps = (save: () => Promise<void>) => {
    const sent: string[] = [];
    return { sent, d: { save, mail: async (m: { subject: string }) => { sent.push(m.subject); } } };
  };

  it('el campo trampa lleno: no guarda ni avisa, pero parece enviado', async () => {
    const saved: unknown[] = [];
    const { sent, d } = deps(async () => { saved.push(1); });
    expect(await processCustom(form({ ...ok, web: 'http://spam' }), d)).toBe('enviado');
    expect(saved).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('guarda y avisa; con que funcione una de las dos basta', async () => {
    const a = deps(async () => {});
    expect(await processCustom(form(ok), a.d)).toBe('enviado');
    expect(a.sent).toHaveLength(1);
    const b = deps(async () => { throw new Error('caída'); });
    expect(await processCustom(form(ok), b.d)).toBe('enviado');
    expect(await processCustom(form(ok), { save: async () => { throw new Error('caída'); }, mail: async () => { throw new Error('caída'); } })).toBe('error_correo');
  });

  it('si la base frena el envío (demasiadas solicitudes), no se guarda ni se manda correo', async () => {
    const { sent, d } = deps(async () => { throw new Error('rate_limited'); });
    expect(await processCustom(form(ok), d)).toBe('error_limite');
    expect(sent).toEqual([]);
  });

  it('datos inválidos: ni guarda ni avisa', async () => {
    const { sent, d } = deps(async () => { throw new Error('no debería'); });
    expect(await processCustom(form({ email: 'nope', texto: 'Una chaqueta con estrellas' }), d)).toBe('error_email');
    expect(sent).toEqual([]);
  });
});
