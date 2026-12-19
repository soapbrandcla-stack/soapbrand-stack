/*
 * Colecciones y drops (panel 06): fases, fechas, KPIs, llaves y lista de espera.
 * Reglas puras, sin E/S. Las mismas reglas viven en la base
 * (20261216140000_panel_drops.sql): private.drop_dates_error y private.drop_phase.
 */
import type { DropPhase } from '@/modules/catalog/domain';
import { madrid, shortDate } from '@/modules/crm/domain';
import { csvCell } from '@/modules/orders/domain';
import type { Role } from '@/modules/panel/roles';

export type DropNotice = { subject: string; scheduled_for: string | null; updated_at: string };

/** Lo que devuelve admin_drops por drop (la fase la calcula la base con la misma regla que dropPhase). */
export type DropFacts = {
  id: string; slug: string; number: string; name: string; copy: string; draft: boolean;
  announce_at: string | null; key_opens_at: string | null; opens_at: string | null; archived_at: string | null; created_at: string;
  phase: DropPhase; sold_out: boolean;
  /** Piezas activas que no están despublicadas (también borradores) y sus unidades disponibles. */
  pieces: number; units_available: number;
  /** Unidades vendidas (pedidos cobrados que descontaron stock) e ingresos netos de reembolsos, IVA incluido. */
  units_sold: number; revenue_cents: number;
  /** «Si se vende todo»: Σ precio × disponible. */
  potential_cents: number;
  waitlist_consent: number; waitlist_total: number;
  keys_used: number; keys_total: number;
  notice: DropNotice | null;
};

export type KeyBatch = {
  id: string; name: string; channel: string; uses_per_key: number; key_count: number;
  used: number; total: number; expires_at: string | null; revoked_at: string | null; created_at: string;
};
export type DropDetail = DropFacts & { batches: KeyBatch[]; products: { slug: string; name: string; status: string }[] };
export type DropsList = { drops: DropFacts[] };

export const canWriteDrops = (r: Role) => r === 'dueno' || r === 'tienda';

export const PHASE_LABEL: Record<DropPhase, string> = {
  borrador: 'Borrador', anunciado: 'Anunciado', llave: 'Con llave', abierto: 'Abierto', agotado: 'Agotado', archivo: 'Archivo',
};
export const PHASE_CHIP: Record<DropPhase, string> = { borrador: '', anunciado: 'is-warn', llave: 'is-hot', abierto: 'is-ok', agotado: '', archivo: '' };
const ORDER: DropPhase[] = ['borrador', 'anunciado', 'llave', 'abierto', 'agotado', 'archivo'];

const two = (n: number) => String(n).padStart(2, '0');
/** «18 dic · 20:00» (hora de Madrid). */
export function dayHour(iso: string): string {
  const m = madrid(new Date(iso));
  return `${shortDate(iso)} · ${two(m.hour)}:${two(m.minute)}`;
}

// ---------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------
export type DropDates = { draft: boolean; announce_at: string | null; key_opens_at: string | null; opens_at: string | null; archived_at: string | null };
export type DatesError = 'key_needs_announce' | 'key_needs_open' | 'archive_needs_open' | 'dates_order' | 'publish_needs_date';

const t = (iso: string | null) => (iso === null ? null : new Date(iso).getTime());

/**
 * Orden coherente: anuncio ≤ llave < apertura < archivo. La llave necesita
 * anuncio (sin él el drop no se ve) y apertura; el archivo, apertura. Fuera de
 * borrador, alguna fecha en la que se vea (anuncio o apertura).
 */
export function dropDatesError(d: DropDates): DatesError | null {
  const [a, k, o, x] = [t(d.announce_at), t(d.key_opens_at), t(d.opens_at), t(d.archived_at)];
  if (k !== null && a === null) return 'key_needs_announce';
  if (k !== null && o === null) return 'key_needs_open';
  if (x !== null && o === null) return 'archive_needs_open';
  if ((a !== null && k !== null && a > k) || (a !== null && o !== null && a > o) || (k !== null && o !== null && k >= o) || (o !== null && x !== null && o >= x)) return 'dates_order';
  if (!d.draft && a === null && o === null) return 'publish_needs_date';
  return null;
}

// ---------------------------------------------------------------------------
// Línea de fases del canvas: ✓ hecho, ● en curso, pendiente o saltado
// ---------------------------------------------------------------------------
export type Step = { phase: DropPhase; label: string; when: string; state: 'done' | 'now' | 'todo' | 'skip' };

export function phaseSteps(d: Pick<DropFacts, 'phase' | 'created_at' | 'announce_at' | 'key_opens_at' | 'opens_at' | 'archived_at'>): Step[] {
  const cur = ORDER.indexOf(d.phase);
  const when: Record<DropPhase, string> = {
    borrador: shortDate(d.created_at),
    anunciado: d.announce_at ? shortDate(d.announce_at) : 'sin fecha',
    llave: d.key_opens_at ? dayHour(d.key_opens_at) : 'sin llave',
    abierto: d.opens_at ? dayHour(d.opens_at) : 'sin fecha',
    agotado: 'automático',
    archivo: d.archived_at ? dayHour(d.archived_at) : 'sin fecha',
  };
  return ORDER.map((phase, i) => {
    let state: Step['state'] = i < cur ? 'done' : i === cur ? 'now' : 'todo';
    // Lo que no pasó: un drop sin llave, o un archivo al que se llegó sin agotarse.
    if (state === 'done' && ((phase === 'llave' && !d.key_opens_at) || phase === 'agotado')) state = 'skip';
    if (state === 'todo' && phase === 'llave' && !d.key_opens_at) state = 'skip';
    return { phase, label: PHASE_LABEL[phase], when: when[phase], state };
  });
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------
export function dropKpis(d: Pick<DropFacts, 'units_sold' | 'units_available'>): { unitsTotal: number; soldBp: number | null } {
  const unitsTotal = d.units_sold + d.units_available;
  return { unitsTotal, soldBp: unitsTotal ? Math.round((d.units_sold * 10_000) / unitsTotal) : null };
}

/** El drop que abre antes (no borrador, sin abrir todavía). Para «Lo urgente» del Inicio. */
export function nextDrop<T extends Pick<DropFacts, 'draft' | 'opens_at' | 'phase'>>(list: T[], now: Date): T | null {
  return list
    .filter((d) => !d.draft && d.opens_at && new Date(d.opens_at).getTime() > now.getTime() && (d.phase === 'anunciado' || d.phase === 'llave' || d.phase === 'borrador'))
    .sort((a, b) => new Date(a.opens_at!).getTime() - new Date(b.opens_at!).getTime())[0] ?? null;
}

/** Fila de «Lo urgente» del Inicio: «Sweet Temptation abre el 20 dic» + «214 personas en lista de espera. Aviso sin programar.» */
export function dropReminder(d: Pick<DropFacts, 'name' | 'opens_at' | 'waitlist_consent' | 'notice'>): { title: string; detail: string } {
  const n = d.waitlist_consent;
  const list = n ? `${n.toLocaleString('es-ES')} ${n === 1 ? 'persona' : 'personas'} en lista de espera.` : 'Nadie en lista de espera todavía.';
  const notice = d.notice?.scheduled_for ? `Aviso programado para el ${shortDate(d.notice.scheduled_for)} (envío real no activo).` : 'Aviso sin programar.';
  return { title: `${d.name} abre el ${shortDate(d.opens_at)}`, detail: `${list} ${notice}` };
}

// ---------------------------------------------------------------------------
// Llaves
// ---------------------------------------------------------------------------
/** 32 signos sin los que se confunden (0/O, 1/I): 5 bits por carácter, 10 caracteres = 50 bits. Los genera el servidor (secure.ts). */
export const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const KEY_LENGTH = 10;
export const BATCH_NAME_RE = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;

/** Lo que escribe la gente («k7mx2-qrpwz ») → «K7MX2QRPWZ». La huella (HMAC) se calcula sobre esto. */
export const normalizeKey = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
/** «K7MX2QRPWZ» → «K7MX2-QRPWZ» (más fácil de leer y de dictar). */
export const formatKey = (code: string) => (code.length === KEY_LENGTH ? `${code.slice(0, 5)}-${code.slice(5)}` : code);

// ---------------------------------------------------------------------------
// CSV (Excel en español: punto y coma, UTF-8 con BOM, a prueba de fórmulas)
// ---------------------------------------------------------------------------
const csv = (head: string[], rows: unknown[][]) =>
  '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

export const keysCsv = (batch: string, codes: string[]) => csv(['Lote', 'Código'], codes.map((c) => [batch, formatKey(c)]));

export function waitlistCsv(rows: { email: string; created_at: string }[]): string {
  return csv(['Email', 'Se apuntó'], rows.map((r) => {
    const m = madrid(new Date(r.created_at));
    return [r.email, `${two(m.day)}/${two(m.month)}/${m.year}`];
  }));
}

// ---------------------------------------------------------------------------
// Fechas de los formularios (datetime-local, hora de Madrid) ↔ UTC
// ---------------------------------------------------------------------------
/** «2026-12-20T20:00» en Madrid → ISO en UTC. '' → null; ilegible → 'invalid'. */
export function madridLocalToIso(raw: string): string | null | 'invalid' {
  const v = raw.trim();
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return 'invalid';
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const want = Date.UTC(y, mo - 1, d, h, mi);
  if (Number.isNaN(want) || new Date(want).getUTCMonth() !== mo - 1 || h > 23 || mi > 59) return 'invalid';
  // Se corrige dos veces con el desfase de Madrid en ese instante (cambia en verano).
  let guess = want;
  for (let i = 0; i < 2; i++) {
    const p = madrid(new Date(guess));
    guess += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(guess).toISOString();
}

/** ISO → «2026-12-20T20:00» (Madrid) para el valor de un datetime-local. */
export function isoToMadridLocal(iso: string | null): string {
  if (!iso) return '';
  const p = madrid(new Date(iso));
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}

// ---------------------------------------------------------------------------
// Lista de espera
// ---------------------------------------------------------------------------
/**
 * Texto literal de la casilla de «Avísame». La base guarda este mismo texto
 * (waitlist_join → private.waitlist_wording) como prueba del consentimiento.
 */
export const waitlistConsentText = (dropName: string) => `Quiero que me aviséis por correo cuando abra ${dropName}.`;
/** Versión del aviso de «Avísame» (cambiar si cambia el texto de la casilla o del aviso de protección de datos). */
export const WAITLIST_NOTICE_VERSION = '2026-12-17';

/**
 * ¿Petición que viene de otra web (Sec-Fetch-Site)? La exportación es un GET con
 * datos personales y deja rastro en el registro: un enlace desde otro sitio no
 * debe dispararla. Sin cabecera (navegadores viejos) o tecleada a mano, se permite.
 */
export const crossSiteRequest = (secFetchSite: string | null) => secFetchSite !== null && secFetchSite !== 'same-origin' && secFetchSite !== 'none';
