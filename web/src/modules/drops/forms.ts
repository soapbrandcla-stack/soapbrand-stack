/* Formularios de Colecciones y drops → datos para las funciones admin_drop*. Puro y probado. */
import { slugify } from '@/modules/market/domain';
import { BATCH_NAME_RE, dropDatesError, madridLocalToIso } from './domain';

const line = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const block = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

export type FormResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type DropData = {
  name: string; number: string; slug: string; copy: string; draft: boolean;
  announce_at: string | null; key_opens_at: string | null; opens_at: string | null; archived_at: string | null;
};

/** Alta o edición: nombre, número, URL (sale del nombre si va vacía), texto, borrador y las cuatro fechas (hora de Madrid). */
export function readDrop(f: FormData): FormResult<DropData> {
  const name = line(f, 'nombre', 80);
  if (!name) return { ok: false, error: 'invalid_name' };
  const number = line(f, 'numero', 3);
  if (!/^\d{2,3}$/.test(number)) return { ok: false, error: 'invalid_number' };
  const slug = line(f, 'slug', 60).toLowerCase() || slugify(name);
  // «nueva» es la ruta del alta en el panel (/panel/colecciones/nueva).
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 3 || slug === 'nueva') return { ok: false, error: 'invalid_slug' };
  const copy = block(f, 'texto', 601);
  if (copy.length > 600) return { ok: false, error: 'text_too_long' };
  const dates = ['anuncio', 'llave', 'apertura', 'archivo'].map((k) => madridLocalToIso(line(f, k, 20)));
  if (dates.includes('invalid')) return { ok: false, error: 'invalid_date' };
  const [announce_at, key_opens_at, opens_at, archived_at] = dates as (string | null)[];
  const data: DropData = {
    name, number, slug, copy, draft: f.get('borrador') === '1',
    announce_at: announce_at!, key_opens_at: key_opens_at!, opens_at: opens_at!, archived_at: archived_at!,
  };
  const err = dropDatesError(data);
  return err ? { ok: false, error: err } : { ok: true, data };
}

export type BatchData = { name: string; channel: string; uses_per_key: number; count: number; expires_at: string | null };

/** Lote de llaves: nombre (ST-TIKTOK), canal, usos por llave (1–1000), cuántas (1–500) y caducidad opcional. */
export function readBatch(f: FormData): FormResult<BatchData> {
  const name = line(f, 'lote', 40).toUpperCase().replace(/\s+/g, '-');
  const channel = line(f, 'canal', 40);
  const uses = Number(line(f, 'usos', 4)), count = Number(line(f, 'llaves', 3));
  const expires = madridLocalToIso(line(f, 'caduca', 20));
  if (!BATCH_NAME_RE.test(name) || name.length < 2 || !channel || !Number.isInteger(uses) || uses < 1 || uses > 1000
      || !Number.isInteger(count) || count < 1 || count > 500 || expires === 'invalid') return { ok: false, error: 'invalid_batch' };
  return { ok: true, data: { name, channel, uses_per_key: uses, count, expires_at: expires } };
}

export type NoticeData = { subject: string; scheduled_for: string | null };

/** Borrador del aviso a la lista de espera: asunto (1–120) y fecha prevista. No se envía nada. */
export function readNotice(f: FormData): FormResult<NoticeData> {
  const subject = line(f, 'asunto', 121);
  const when = madridLocalToIso(line(f, 'fecha', 20));
  if (!subject || subject.length > 120 || when === 'invalid') return { ok: false, error: 'invalid_notice' };
  return { ok: true, data: { subject, scheduled_for: when } };
}
