/*
 * Contenido web de EJEMPLO (diseño «Back-office y CRM», pantalla 13,
 * Contenido.dc.html). Solo en modo demo, sin Supabase: nada se guarda.
 *   - Textos: los de la tienda en el código (los valores por defecto de
 *     domain.ts), todos publicados y sin borradores. Donde el canvas trae otro
 *     texto de ejemplo («Tu bolsa está vacía. Como nuestra paciencia.», «Recibido.
 *     Ya estamos fingiendo…»), manda lo que la tienda pinta hoy: la demo enseña
 *     la web de verdad.
 *   - «Cuándo se cambió»: las etiquetas del canvas. Legales: «Fuera del panel»
 *     (el canvas dice «Revisado por gestoría», pero las páginas legales dicen que
 *     su texto es provisional y aún no lo ha revisado nadie: no se afirma).
 *   - Historial: vacío (el canvas no trae ninguno y no se inventa quién cambió qué).
 */
import type { ContentRow, HistoryEntry, SectionId } from './domain';

export const DEMO_WHEN: Record<SectionId, string> = {
  portada: 'Hace 2 días', colecciones: 'Hace 1 semana', bio: 'Hace 1 mes', grafico: 'Hace 1 mes',
  archivo: 'Automático', customs: 'Hace 3 días', micro: 'Ayer', legal: 'Fuera del panel',
};

export const demoRows = (): ContentRow[] => [];
export const demoHistory = (): HistoryEntry[] => [];
