import { describe, expect, it } from 'vitest';
import { customMail, readCustom, validateCustom } from '@/modules/customs/form';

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
});
