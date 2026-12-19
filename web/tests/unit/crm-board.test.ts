/*
 * Tablero de customs: la lógica de teclado del arrastre (función pura de estado).
 * Espacio/Enter coge, ←/→ cambian de columna, Enter suelta, Escape cancela.
 */
import { describe, expect, it } from 'vitest';
import { BOARD_TARGETS, boardKey, colOfStage, moveErrorText, type Held } from '@/modules/crm/board';
import { BOARD, MOVE_ERROR_TEXT } from '@/modules/crm/domain';

const card = { id: 'cu-alfombra', title: 'Look de alfombra roja', col: 1 };

describe('columnas del tablero', () => {
  it('las cinco del diseño y «Perdido» al final, cada una con la fase a la que mueve', () => {
    expect(BOARD_TARGETS.map((t) => t.label)).toEqual([...BOARD.map((c) => c.label), 'Perdido']);
    expect(BOARD_TARGETS.map((t) => t.stage)).toEqual(['solicitud', 'presupuesto', 'senal', 'produccion', 'entregado', 'perdido']);
  });

  it('cada fase cae en su columna (briefing con solicitud, cobrado con entregado)', () => {
    expect(colOfStage('solicitud')).toBe(0);
    expect(colOfStage('briefing')).toBe(0);
    expect(colOfStage('presupuesto')).toBe(1);
    expect(colOfStage('cobrado')).toBe(4);
    expect(colOfStage('perdido')).toBe(5);
  });
});

describe('teclado', () => {
  it('Espacio o Enter coge la tarjeta y lo anuncia con su columna', () => {
    for (const key of [' ', 'Enter']) {
      const r = boardKey(null, key, card);
      expect(r.handled).toBe(true);
      expect(r.held).toEqual({ id: card.id, title: card.title, from: 1, at: 1 });
      expect(r.effect).toEqual({ kind: 'announce', text: expect.stringMatching(/^Cogido: «Look de alfombra roja» · Columna: Presupuesto enviado\./) });
    }
  });

  it('sin coger, las flechas no hacen nada (el navegador sigue con lo suyo)', () => {
    const r = boardKey(null, 'ArrowRight', card);
    expect(r).toEqual({ held: null, handled: false, effect: { kind: 'none' } });
  });

  it('←/→ cambian de columna sin salirse de los bordes', () => {
    let held: Held | null = boardKey(null, ' ', card).held;
    let r = boardKey(held, 'ArrowRight', card);
    expect(r.held?.at).toBe(2);
    expect(r.effect).toEqual({ kind: 'announce', text: 'Columna: Aceptado · señal' });
    held = r.held;
    for (let i = 0; i < 10; i++) held = boardKey(held, 'ArrowRight', card).held;
    expect(held?.at).toBe(BOARD_TARGETS.length - 1);
    for (let i = 0; i < 10; i++) held = boardKey(held, 'ArrowLeft', card).held;
    expect(held?.at).toBe(0);
    r = boardKey(held, 'ArrowLeft', card);
    expect(r.held?.at).toBe(0);
    expect(r.effect).toEqual({ kind: 'announce', text: 'Columna: Solicitud' });
  });

  it('Enter suelta en otra columna: pide mover a esa fase', () => {
    const held = boardKey(boardKey(null, 'Enter', card).held, 'ArrowRight', card).held;
    const r = boardKey(held, 'Enter', card);
    expect(r.held).toBeNull();
    expect(r.effect).toEqual({ kind: 'drop', id: card.id, stage: 'senal', text: 'Soltado en Aceptado · señal' });
  });

  it('soltar en la misma columna no mueve nada', () => {
    const r = boardKey(boardKey(null, ' ', card).held, 'Enter', card);
    expect(r.held).toBeNull();
    expect(r.effect).toEqual({ kind: 'announce', text: 'Soltado en Presupuesto enviado: sin cambios.' });
  });

  it('soltar en «Perdido» pide el motivo (el formulario de mover de siempre)', () => {
    let held = boardKey(null, ' ', card).held;
    for (let i = 0; i < 4; i++) held = boardKey(held, 'ArrowRight', card).held;
    expect(held?.at).toBe(5);
    const r = boardKey(held, 'Enter', card);
    expect(r.effect).toEqual({ kind: 'lost', id: card.id, text: 'Soltado en Perdido: falta el motivo.' });
  });

  it('Escape cancela y la tarjeta sigue donde estaba', () => {
    const held = boardKey(boardKey(null, ' ', card).held, 'ArrowRight', card).held;
    const r = boardKey(held, 'Escape', card);
    expect(r.held).toBeNull();
    expect(r.handled).toBe(true);
    expect(r.effect).toEqual({ kind: 'announce', text: 'Cancelado: «Look de alfombra roja» sigue en Presupuesto enviado.' });
  });

  it('con una tarjeta cogida, las teclas de otra no la sueltan ni la mueven', () => {
    const held = boardKey(null, ' ', card).held;
    const r = boardKey(held, 'Enter', { ...card, id: 'cu-otro' });
    expect(r).toEqual({ held, handled: false, effect: { kind: 'none' } });
  });

  it('otras teclas con la tarjeta cogida no hacen nada', () => {
    const held = boardKey(null, ' ', card).held;
    expect(boardKey(held, 'a', card)).toEqual({ held, handled: false, effect: { kind: 'none' } });
  });
});

describe('mensajes de error al mover', () => {
  it('los de las reglas salen de domain.ts; lo desconocido, un mensaje genérico', () => {
    expect(moveErrorText('quote_required')).toBe(MOVE_ERROR_TEXT.quote_required);
    expect(moveErrorText('demo')).toBe(MOVE_ERROR_TEXT.demo);
    expect(moveErrorText('unknown_customer')).toMatch(/Cliente borrado/);
    expect(moveErrorText('error')).toMatch(/No se ha podido mover/);
  });
});
