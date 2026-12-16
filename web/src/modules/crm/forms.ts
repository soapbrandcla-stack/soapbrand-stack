/* Formularios del panel → datos para las funciones admin_crm_*. Puro y probado. */
import { parseEuros } from '@/lib/money';
import { ITEM_STATUS_LABEL, type CustomerKind, type CustomItem, type ItemStatus, type QuoteLine } from './domain';

const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const date = (f: FormData, k: string) => { const v = text(f, k, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
const hours = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 && n < 1000 ? Math.round(n * 4) / 4 : 0; };

/** Importe escrito a mano: «1.450», «1.450,50 €», «650» o «12.5». */
export function euroInput(raw: string): number | null {
  const v = raw.replace(/€/g, '').replace(/\s/g, '');
  return parseEuros(/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(v) ? v.replace(/\./g, '') : v);
}

/** Etiquetas separadas por comas, sin repetidas (ignora mayúsculas), máximo 20. */
export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw.split(',').map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean)) {
    if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out.slice(0, 20);
}

/** Filas «concepto_N» + «importe_N». Una fila sin concepto se ignora; un importe ilegible es un error. */
export function readQuoteLines(f: FormData): { ok: true; lines: QuoteLine[] } | { ok: false; row: number } {
  const lines: QuoteLine[] = [];
  for (let i = 0; i < 30; i++) {
    const concept = text(f, `concepto_${i}`, 160);
    const raw = text(f, `importe_${i}`, 20);
    if (!concept && !raw) continue;
    if (!concept) return { ok: false, row: i + 1 };
    const negative = raw.startsWith('-') || raw.startsWith('−');
    const cents = euroInput(raw.replace(/^[-−]\s*/, ''));
    if (cents == null) return { ok: false, row: i + 1 };
    lines.push({ concept, cents: negative ? -cents : cents });
  }
  return { ok: true, lines };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function readItems(f: FormData): CustomItem[] {
  const items: CustomItem[] = [];
  for (let i = 0; i < 30; i++) {
    const name = text(f, `pieza_${i}`, 160);
    if (!name) continue;
    const st = text(f, `estado_${i}`, 20) as ItemStatus;
    const id = text(f, `pieza_id_${i}`, 36);
    items.push({
      ...(UUID.test(id) ? { id } : {}),
      name,
      status: st in ITEM_STATUS_LABEL ? st : 'cola',
      hours_planned: hours(text(f, `previstas_${i}`, 10)),
      hours_real: hours(text(f, `reales_${i}`, 10)),
      material_cents: euroInput(text(f, `material_${i}`, 20) || '0') ?? 0,
    });
  }
  return items;
}

/** Límites de las preferencias (los mismos que private.valid_preferences en la base). */
export const PREFS = { keys: 20, key: 40, value: 200 } as const;

/** Filas «pref_clave_N» + «pref_valor_N» → objeto. Fila a medias, fuera; clave repetida (sin mirar mayúsculas), gana la última. */
export function readPreferences(f: FormData): Record<string, string> {
  const byKey = new Map<string, [string, string]>();
  for (let i = 0; i < 40; i++) {
    const k = text(f, `pref_clave_${i}`, PREFS.key);
    const v = text(f, `pref_valor_${i}`, PREFS.value);
    if (!k || !v) continue;
    const id = k.toLowerCase();
    if (!byKey.has(id) && byKey.size >= PREFS.keys) continue;
    byKey.delete(id);
    byKey.set(id, [k, v]);
  }
  return Object.fromEntries(byKey.values());
}

export function readCustomer(f: FormData) {
  const kind = text(f, 'tipo', 20) as CustomerKind;
  return {
    preferences: readPreferences(f),
    email: text(f, 'email', 200).toLowerCase(),
    name: text(f, 'nombre', 120),
    phone: text(f, 'telefono', 30),
    city: text(f, 'ciudad', 120),
    kind: (['particular', 'artista', 'empresa'] as const).includes(kind) ? kind : 'particular',
    tags: parseTags(String(f.get('etiquetas') ?? '')),
  };
}

export function readNewCustom(f: FormData) {
  return {
    customer_id: text(f, 'cliente', 36) || undefined,
    email: text(f, 'email', 200).toLowerCase(),
    name: text(f, 'nombre', 120),
    title: text(f, 'titulo', 160),
    event_label: text(f, 'evento', 120),
    event_date: date(f, 'fecha_evento'),
    due_date: date(f, 'entrega'),
    brief: String(f.get('briefing') ?? '').trim().slice(0, 8000),
  };
}

export function readCustomData(f: FormData) {
  const raw = text(f, 'senal', 20);
  const deposit = raw ? euroInput(raw) : null;
  if (raw && deposit == null) return { ok: false as const, error: 'senal' as const };
  return { ok: true as const, data: {
    title: text(f, 'titulo', 160),
    event_label: text(f, 'evento', 120),
    event_date: date(f, 'fecha_evento'),
    due_date: date(f, 'entrega'),
    confidential_until: date(f, 'confidencial'),
    brief: String(f.get('briefing') ?? '').trim().slice(0, 8000),
    deposit_cents: deposit,
  } };
}

