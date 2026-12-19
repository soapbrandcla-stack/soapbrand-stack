/*
 * Colecciones y drops de EJEMPLO del panel (diseño «Back-office y CRM», pantalla 06,
 * Colecciones.dc.html). Solo en modo demo, sin Supabase: nada se guarda y no hay
 * llaves de verdad. Cifras, fases, fechas, lotes y asunto del aviso salen del canvas;
 * las piezas de cada drop, del Market de ejemplo (src/modules/market/demo.ts).
 * Lo que el diseño no da va como TODO-MATERIAL (textos) o a 0 (lista de espera y
 * llaves de Organic Fusion), sin inventar.
 * La fase va fija, como en el canvas (no se recalcula con la fecha de hoy).
 */
import { demoMarket } from '@/modules/market/demo';
import type { DropDetail, DropFacts, DropsList, KeyBatch } from './domain';

const TODO = 'TODO-MATERIAL';

/** «Hoy» del canvas: con la fase fija, el próximo drop se elige con esta fecha y la demo no caduca el 20 dic. */
export const DEMO_NOW = '2026-12-16T12:00:00Z';

const DROPS: DropFacts[] = [
  {
    id: 'd-sweet-temptation', slug: 'sweet-temptation', number: '02', name: 'Sweet Temptation', copy: TODO, draft: false,
    announce_at: '2026-12-10T09:00:00Z', key_opens_at: '2026-12-18T19:00:00Z', opens_at: '2026-12-20T19:00:00Z', archived_at: null,
    created_at: '2026-12-01T09:00:00Z', phase: 'llave', sold_out: false,
    pieces: 9, units_available: 64, units_sold: 0, revenue_cents: 0, potential_cents: 512_000,
    waitlist_consent: 214, waitlist_total: 214, keys_used: 12, keys_total: 40,
    notice: { subject: 'Abrimos Sweet Temptation. Lo sentimos.', scheduled_for: null, updated_at: '2026-12-15T10:00:00Z' },
  },
  {
    id: 'd-organic-fusion', slug: 'organic-fusion', number: '01', name: 'Organic Fusion', copy: TODO, draft: false,
    announce_at: null, key_opens_at: null, opens_at: '2026-11-08T19:00:00Z', archived_at: null,
    created_at: '2026-11-08T19:00:00Z', phase: 'abierto', sold_out: false,
    pieces: 3, units_available: 23, units_sold: 41, revenue_cents: 341_000, potential_cents: 0,
    waitlist_consent: 0, waitlist_total: 0, keys_used: 0, keys_total: 0, notice: null,
  },
];

const BATCHES: Record<string, KeyBatch[]> = {
  'sweet-temptation': [
    { id: 'b-st-tiktok', name: 'ST-TIKTOK', channel: 'TikTok', uses_per_key: 1, key_count: 25, used: 9, total: 25, expires_at: '2026-12-20T19:00:00Z', revoked_at: null, created_at: '2026-12-10T09:00:00Z' },
    { id: 'b-st-clientes', name: 'ST-CLIENTES', channel: 'Correo', uses_per_key: 1, key_count: 15, used: 3, total: 15, expires_at: '2026-12-20T19:00:00Z', revoked_at: null, created_at: '2026-12-10T09:00:00Z' },
  ],
};

export const demoDrops = (): DropsList => ({ drops: structuredClone(DROPS) });

export function demoDrop(slug: string): DropDetail | null {
  const d = DROPS.find((x) => x.slug === slug);
  if (!d) return null;
  const products = demoMarket().pieces.filter((p) => p.drop.slug === slug).map((p) => ({ slug: p.slug, name: p.name, status: p.status }));
  return { ...structuredClone(d), batches: structuredClone(BATCHES[slug] ?? []), products };
}
