/*
 * Ajustes y equipo de EJEMPLO (diseño «Back-office y CRM», pantalla 14,
 * Ajustes.dc.html). Solo en modo demo, sin Supabase: nada se guarda.
 *   - Equipo: las filas del canvas. Solo «Albert» tiene nombre; las otras dos
 *     son «[Persona]» en el canvas y así se quedan (no se inventan nombres).
 *   - Envíos y tarifa: los importes de siempre (los del canvas).
 *   - Datos de empresa: vacíos (TODO-MATERIAL: el canvas no los trae y no se inventan).
 *   - Sin invitaciones pendientes.
 */
import type { InviteRow, Member } from './domain';

export const DEMO_MEMBERS: Member[] = [
  { id: 'p-albert', name: 'Albert', role: 'dueno', active: true, mfa: true, me: true },
  { id: 'p-tienda', name: '[Persona]', role: 'tienda', active: true, mfa: true, me: false },
  { id: 'p-taller', name: '[Persona]', role: 'taller', active: true, mfa: false, me: false },
];

export const DEMO_INVITES: InviteRow[] = [];
