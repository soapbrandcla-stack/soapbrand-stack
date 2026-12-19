/*
 * Tablero de customs: lógica pura del arrastre con teclado (sin DOM ni red).
 * La tarjeta se coge con Espacio o Enter, ←/→ la llevan de columna, Enter la
 * suelta y Escape cancela. Lo que se anuncia (región aria-live) sale de aquí.
 * Mover de verdad lo decide la base (admin_crm_custom_move): esto solo dice adónde.
 */
import { BOARD, MOVE_ERROR_TEXT, type Stage } from './domain';

export type BoardTarget = { key: string; label: string; stage: Stage };

/** Las columnas del diseño (cada una mueve a su primera fase) y «Perdido» al final, que pide motivo. */
export const BOARD_TARGETS: readonly BoardTarget[] = [
  ...BOARD.map((c) => ({ key: c.key, label: c.label, stage: c.stages[0]! })),
  { key: 'perdido', label: 'Perdido', stage: 'perdido' },
];

/** Columna en la que se pinta una fase (briefing con solicitud, cobrado con entregado). */
export function colOfStage(stage: Stage): number {
  if (stage === 'perdido') return BOARD_TARGETS.length - 1;
  return BOARD.findIndex((c) => c.stages.includes(stage));
}

export type Held = { id: string; title: string; from: number; at: number };
export type BoardEffect =
  | { kind: 'none' }
  | { kind: 'announce'; text: string }
  | { kind: 'drop'; id: string; stage: Stage; text: string }
  | { kind: 'lost'; id: string; text: string };
export type BoardStep = { held: Held | null; handled: boolean; effect: BoardEffect };

const label = (i: number, targets: readonly BoardTarget[]) => targets[i]!.label;

/** Soltar en la columna `at`: sin cambios, a «Perdido» (falta el motivo) o mover a su fase. */
export function dropAt(held: Held, targets: readonly BoardTarget[] = BOARD_TARGETS): BoardEffect {
  const to = targets[held.at]!;
  if (held.at === held.from) return { kind: 'announce', text: `Soltado en ${to.label}: sin cambios.` };
  if (to.stage === 'perdido') return { kind: 'lost', id: held.id, text: `Soltado en ${to.label}: falta el motivo.` };
  return { kind: 'drop', id: held.id, stage: to.stage, text: `Soltado en ${to.label}` };
}

/** Una tecla sobre la tarjeta `card`: el nuevo estado y qué hacer. `handled`: hay que cortar lo que haría el navegador. */
export function boardKey(held: Held | null, key: string, card: { id: string; title: string; col: number },
  targets: readonly BoardTarget[] = BOARD_TARGETS): BoardStep {
  const none: BoardStep = { held, handled: false, effect: { kind: 'none' } };
  if (!held) {
    if (key !== ' ' && key !== 'Enter') return none;
    const next = { id: card.id, title: card.title, from: card.col, at: card.col };
    return {
      held: next, handled: true,
      effect: { kind: 'announce', text: `Cogido: «${card.title}» · Columna: ${label(card.col, targets)}. Flechas izquierda y derecha para cambiar de columna, Enter para soltar, Escape para cancelar.` },
    };
  }
  if (held.id !== card.id) return none;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowLeft': {
      const at = Math.min(targets.length - 1, Math.max(0, held.at + (key === 'ArrowRight' ? 1 : -1)));
      return { held: { ...held, at }, handled: true, effect: { kind: 'announce', text: `Columna: ${label(at, targets)}` } };
    }
    case 'Enter':
    case ' ':
      return { held: null, handled: true, effect: dropAt(held, targets) };
    case 'Escape':
      return { held: null, handled: true, effect: { kind: 'announce', text: `Cancelado: «${held.title}» sigue en ${label(held.from, targets)}.` } };
    default:
      return none;
  }
}

/** Texto de un error al mover: los de las reglas (domain.ts) o uno genérico. */
export function moveErrorText(code: string): string {
  if (code in MOVE_ERROR_TEXT) return MOVE_ERROR_TEXT[code as keyof typeof MOVE_ERROR_TEXT];
  if (code === 'unknown_customer') return 'Cliente borrado: el encargo solo se puede cerrar (cobrado o perdido).';
  return 'No se ha podido mover. Recarga la página y vuelve a intentarlo.';
}
