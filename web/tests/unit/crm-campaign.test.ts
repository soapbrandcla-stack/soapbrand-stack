import { describe, expect, it } from 'vitest';
import { demoCustomers } from '@/modules/crm/demo';
import type { CustomerFacts } from '@/modules/crm/domain';
import {
  audienceOf, audienceText, CAMPAIGN_ERROR_TEXT, CAMPAIGN_MAX, campaignParagraphs, cleanBody, cleanSubject, maskEmail,
  readCampaign, SEND_DISABLED_TEXT, segmentOf,
} from '@/modules/crm/campaign';
import { errorCode } from '@/modules/crm/errors';
import { campaignEmail } from '@/modules/mail/campaign-email';

const NOW = new Date('2026-12-15T12:00:00Z');
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const person = (o: Partial<CustomerFacts>): CustomerFacts => ({
  id: 'x', email: 'x@correo.es', name: 'X', phone: null, city: null, kind: 'particular', tags: [], marketing_consent: false,
  consent_at: null, source: null, created_at: '2026-12-01T00:00:00Z', anonymized: false, orders_count: 0, spent_cents: 0,
  last_order_at: null, customs_count: 0, customs_open: 0, waitlist_count: 0, last_contact_at: '2026-12-01T00:00:00Z', ...o,
});

describe('a quién llega un correo de segmento', () => {
  it('solo cuenta como destinatario quien tiene el consentimiento vigente; las fichas borradas no están en ningún segmento', () => {
    const list = [
      person({ id: '1', email: 'ana@correo.es', orders_count: 2, marketing_consent: true }),
      person({ id: '2', email: 'bea@correo.es', orders_count: 3, marketing_consent: false }),
      person({ id: '3', email: 'borrado-1@anonimo.invalid', orders_count: 2, marketing_consent: true, anonymized: true }),
      person({ id: '4', email: 'carla@correo.es', orders_count: 1, marketing_consent: true }),
    ];
    expect(audienceOf(list, 'rep', NOW)).toEqual({ total: 2, consent: 1, excluded: 1, sample: ['a•••@correo.es'] });
    expect(audienceOf(list, 'all', NOW)).toEqual({ total: 3, consent: 2, excluded: 1, sample: ['a•••@correo.es', 'c•••@correo.es'] });
  });

  it('como mucho 5 correos de muestra, enmascarados y en orden alfabético; nunca la lista completa', () => {
    const list = 'hugo,gema,fede,eva,dani,carla,bea,ana'.split(',').map((n, i) => person({ id: String(i), email: `${n}@correo.es`, marketing_consent: true }));
    const a = audienceOf(list, 'all', NOW);
    expect(a.consent).toBe(8);
    expect(a.sample).toEqual(['a•••@correo.es', 'b•••@correo.es', 'c•••@correo.es', 'd•••@correo.es', 'e•••@correo.es']);
    expect(a.sample.join(' ')).not.toMatch(/ana@|bea@/);
  });

  it('enmascara la parte de antes de la arroba', () => {
    expect(maskEmail('lucia.m@correo.es')).toBe('l•••@correo.es');
    expect(maskEmail('x@a.es')).toBe('x•••@a.es');
    expect(maskEmail('sin-arroba')).toBe('•••');
  });

  it('frase de la pantalla, en singular y en plural', () => {
    expect(audienceText({ total: 8, consent: 6, excluded: 2, sample: [] })).toBe('8 personas del segmento · 6 con permiso para recibirlo · se excluyen 2 sin permiso');
    expect(audienceText({ total: 1, consent: 1, excluded: 0, sample: [] })).toBe('1 persona del segmento · 1 con permiso para recibirlo · se excluyen 0 sin permiso');
  });

  it('con los clientes de ejemplo: VIP tiene 3 personas y 2 con permiso', () => {
    expect(audienceOf(demoCustomers(NOW), 'vip', NOW)).toMatchObject({ total: 3, consent: 2, excluded: 1 });
  });

  it('segmentos válidos: los del listado de Clientes', () => {
    expect(segmentOf('vip')).toBe('vip');
    expect(segmentOf('all')).toBe('all');
    expect(segmentOf('otro')).toBeNull();
    expect(segmentOf(undefined)).toBeNull();
  });
});

describe('formulario del correo', () => {
  it('limpia el asunto (una línea) y el cuerpo (párrafos, como mucho una línea en blanco entre ellos)', () => {
    expect(cleanSubject('  Abrimos   el\n drop  ')).toBe('Abrimos el drop');
    expect(cleanBody('\r\n Hola  a todos \r\n\r\n\r\n\r\nSegunda  línea\nsigue  \n\n')).toBe('Hola a todos\n\nSegunda línea\nsigue');
  });

  it('asunto ≤ 78, cuerpo ≤ 4.000 (en caracteres, no en bytes)', () => {
    expect(CAMPAIGN_MAX).toEqual({ subject: 78, body: 4000 });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'ñ'.repeat(78), cuerpo: 'é'.repeat(4000) }))).toMatchObject({ ok: true });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'a'.repeat(79), cuerpo: 'Hola' }))).toEqual({ ok: false, error: 'campaign_subject' });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'Hola', cuerpo: 'a'.repeat(4001) }))).toEqual({ ok: false, error: 'campaign_body' });
  });

  it('pide segmento, asunto y cuerpo; sin HTML', () => {
    expect(readCampaign(form({ segmento: 'vip', asunto: ' ', cuerpo: 'Hola' }))).toEqual({ ok: false, error: 'campaign_subject' });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'Hola', cuerpo: '  \n ' }))).toEqual({ ok: false, error: 'campaign_body' });
    expect(readCampaign(form({ segmento: 'nadie', asunto: 'Hola', cuerpo: 'Hola' }))).toEqual({ ok: false, error: 'campaign_segment' });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'Hola', cuerpo: 'Mira <a href="x">esto</a>' }))).toEqual({ ok: false, error: 'campaign_html' });
    expect(readCampaign(form({ segmento: 'vip', asunto: 'Precio &amp; más', cuerpo: 'Hola' }))).toEqual({ ok: false, error: 'campaign_html' });
    // Un «<» o un «&» sueltos son texto.
    expect(readCampaign(form({ segmento: 'rep', asunto: 'Tú & yo', cuerpo: 'Menos de 3 < 5' }))).toEqual({
      ok: true, data: { segment: 'rep', subject: 'Tú & yo', body: 'Menos de 3 < 5' },
    });
  });

  it('párrafos y saltos de línea para la vista previa', () => {
    expect(campaignParagraphs('Hola\n\nPrimera\nsegunda')).toEqual([['Hola'], ['Primera', 'segunda']]);
    expect(campaignParagraphs('')).toEqual([]);
  });

  it('los errores de la base se reconocen y tienen texto', () => {
    for (const code of ['campaign_segment', 'campaign_subject', 'campaign_body', 'campaign_html', 'unknown_campaign'] as const) {
      expect(errorCode(code)).toBe(code);
      expect(CAMPAIGN_ERROR_TEXT[code].length).toBeGreaterThan(10);
    }
  });

  it('el envío real está desactivado y lo dice', () => {
    expect(SEND_DISABLED_TEXT).toBe('El envío real está desactivado en esta fase: solo vista previa.');
  });
});

describe('plantilla del correo a un segmento', () => {
  const mail = campaignEmail({
    subject: 'Abrimos <el> drop', body: 'Hola & bienvenida\n\nSegundo párrafo\ncon salto', sender: { name: 'Taller S.L.', address: 'Calle 1, Valencia' },
    unsubscribeUrl: 'https://ejemplo.es/correos/baja?t=abc', oneClickUrl: 'https://ejemplo.es/api/correos/baja?t=abc',
  });

  it('escapa el texto: lo escrito nunca es HTML', () => {
    expect(mail.subject).toBe('Abrimos <el> drop');
    expect(mail.html).toContain('Hola &amp; bienvenida');
    expect(mail.html).toContain('Segundo párrafo<br>con salto');
    expect(mail.html).not.toContain('<el>');
  });

  it('pie legal con quién envía, por qué lo recibe y enlace de baja (también con un clic)', () => {
    for (const part of [mail.text, mail.html]) {
      expect(part).toContain('Taller S.L.');
      expect(part).toContain('Recibes este correo porque aceptaste recibir comunicaciones de SOAPBRXND.');
      expect(part).toContain('https://ejemplo.es/correos/baja?t=abc');
    }
    expect(mail.headers).toEqual({ 'List-Unsubscribe': '<https://ejemplo.es/api/correos/baja?t=abc>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  });
});
