'use client';
/*
 * Tablero de customs con arrastre (diseño 07: «Arrastra cada encargo a su fase»).
 * Sin JavaScript es el tablero de siempre: cada tarjeta enlaza a su ficha, donde
 * está el formulario de mover. Con JavaScript, cada tarjeta gana un botón «Mover»:
 *   - ratón o lápiz (y táctil en pantallas anchas): se arrastra con Pointer Events;
 *   - teclado: Espacio/Enter coge, ←/→ cambian de columna, Enter suelta, Escape cancela.
 * Al soltar se llama a moveCustomBoard (admin_crm_custom_move): la base decide y, si
 * dice que no, la tarjeta vuelve y se ve el mensaje. «Perdido» lleva al formulario de
 * mover de la ficha, que pide el motivo. En móvil (< 900 px) no hay arrastre: no
 * estorba el scroll y se mueve desde la ficha.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { moveCustomBoard } from '@/modules/crm/actions';
import { BOARD_TARGETS, boardKey, colOfStage, dropAt, moveErrorText, type BoardEffect, type Held } from '@/modules/crm/board';
import type { Stage } from '@/modules/crm/domain';

export type BoardTile = { id: string; title: string; stage: Stage; body: ReactNode };

const noop = () => () => {};
/** true solo en el navegador ya hidratado (sin setState en un efecto). */
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);
const media = (q: string) => typeof window !== 'undefined' && window.matchMedia(q).matches;

type Drag = { id: string; title: string; from: number; pointerId: number; x: number; y: number; moved: boolean; el: HTMLElement };

export function CustomsBoard({ tiles }: { tiles: BoardTile[] }) {
  const js = useHydrated();
  const router = useRouter();
  const [held, setHeld] = useState<Held | null>(null);
  const [placed, setPlaced] = useState<Record<string, number>>({});
  const [live, setLive] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const drag = useRef<Drag | null>(null);
  const toFocus = useRef<string | null>(null);

  const say = useCallback((text: string) => setLive((prev) => (prev === text ? `${text}\u00a0` : text)), []);
  // Vuelve a poner el foco en el botón de la tarjeta (si cambia de columna, React la monta de nuevo).
  const focusRef = useCallback((id: string) => (el: HTMLButtonElement | null) => {
    if (el && toFocus.current === id) { toFocus.current = null; el.focus(); }
  }, []);

  const colOf = (t: BoardTile) => placed[t.id] ?? colOfStage(t.stage);

  function run(effect: BoardEffect, keyboard: boolean) {
    if (effect.kind === 'none') return;
    say(effect.text);
    if (effect.kind === 'announce') return;
    if (effect.kind === 'lost') {
      router.push(`/panel/customs/${effect.id}?fase=perdido#mover`);
      return;
    }
    const { id, stage, text } = effect;
    const before = placed[id];
    if (keyboard) toFocus.current = id;
    setPlaced((p) => ({ ...p, [id]: colOfStage(stage) }));
    startTransition(async () => {
      const r = await moveCustomBoard(id, stage).catch(() => ({ ok: false as const, error: 'error' }));
      if (r.ok) {
        say(`${text}. Guardado.`);
        router.refresh();
        return;
      }
      const msg = moveErrorText(r.error);
      if (keyboard) toFocus.current = id;
      setPlaced((p) => { const n = { ...p }; if (before === undefined) delete n[id]; else n[id] = before; return n; });
      setError(msg);
      say(`${text}. No se ha movido: ${msg}`);
    });
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement>, t: BoardTile) {
    const step = boardKey(held, e.key, { id: t.id, title: t.title, col: colOf(t) });
    if (!step.handled) return;
    e.preventDefault();
    if (!held) setError(null);
    setHeld(step.held);
    // La columna de destino a la vista («Perdido» queda a la derecha, fuera en pantallas medianas).
    const at = step.held?.at;
    if (at != null && at !== held?.at) {
      setTimeout(() => document.querySelector(`[data-col="${at}"]`)?.scrollIntoView({
        block: 'nearest', inline: 'nearest', behavior: media('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth',
      }), 0);
    }
    run(step.effect, true);
  }

  function onBlur(t: BoardTile) {
    if (held?.id === t.id && !drag.current) {
      say(`Cancelado: «${t.title}» sigue en ${BOARD_TARGETS[held.from]!.label}.`);
      setHeld(null);
    }
  }

  // ------------------------------------------------------------------ puntero
  function onPointerDown(e: PointerEvent<HTMLButtonElement>, t: BoardTile) {
    if (e.button !== 0 || held) return;
    if (e.pointerType === 'touch' && !media('(min-width: 900px)')) return;
    const el = e.currentTarget.closest<HTMLElement>('[data-tile]');
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: t.id, title: t.title, from: colOf(t), pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false, el };
  }

  function colUnder(x: number, y: number, el: HTMLElement): number | null {
    const hit = document.elementsFromPoint(x, y).find((n) => !el.contains(n) && n.closest('[data-col]'));
    const col = hit?.closest<HTMLElement>('[data-col]')?.dataset.col;
    return col == null ? null : Number(col);
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      d.moved = true;
      setError(null);
      say(`Cogido: «${d.title}» · Columna: ${BOARD_TARGETS[d.from]!.label}.`);
    }
    // Con «reducir movimiento», la tarjeta no sigue al puntero: solo se marca la columna de destino.
    if (!media('(prefers-reduced-motion: reduce)')) d.el.style.transform = `translate(${dx}px, ${dy}px)`;
    const at = colUnder(e.clientX, e.clientY, d.el) ?? held?.at ?? d.from;
    if (held?.at !== at) {
      setHeld({ id: d.id, title: d.title, from: d.from, at });
      if (held) say(`Columna: ${BOARD_TARGETS[at]!.label}`);
    }
  }

  function endDrag(e: PointerEvent<HTMLButtonElement>, cancel: boolean) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    d.el.style.transform = '';
    if (!d.moved) return;
    const h = held ?? { id: d.id, title: d.title, from: d.from, at: d.from };
    setHeld(null);
    if (cancel) say(`Cancelado: «${d.title}» sigue en ${BOARD_TARGETS[d.from]!.label}.`);
    else run(dropAt(h), false);
  }

  const showLost = js && held != null;
  const cols = BOARD_TARGETS.slice(0, showLost ? BOARD_TARGETS.length : BOARD_TARGETS.length - 1);
  return (
    <>
      {js && <p id="tablero-ayuda" className="pn-dim pn-small pn-board-help">
        Con teclado: en «Mover», Espacio o Enter para coger el encargo, flechas izquierda y derecha para cambiar de columna, Enter para soltar y Escape para cancelar.
      </p>}
      <p id="tablero-anuncio" className="tk-sr" aria-live="assertive" aria-atomic="true">{live}</p>
      {error && <p className="pn-note is-bad" role="alert">{error}</p>}
      <div className={`pn-board${held ? ' is-dragging' : ''}`}>
        {cols.map((col, i) => {
          const list = col.key === 'perdido' ? [] : tiles.filter((t) => colOf(t) === i);
          const target = held != null && held.at === i && held.from !== i;
          return (
            <section className={`pn-col${target ? ' is-target' : ''}${col.key === 'perdido' ? ' is-lost' : ''}`} key={col.key} data-col={i} aria-labelledby={`col-${col.key}`}>
              <header><h2 className="pn-m" id={`col-${col.key}`}>{col.label}</h2><span className="pn-m">{col.key === 'perdido' ? 'Pide motivo' : list.length}</span></header>
              {list.map((t) => (
                <article key={t.id} data-tile={t.id} className={`pn-card pn-tile${held?.id === t.id ? ' is-held' : ''}`}>
                  {t.body}
                  {js && (
                    <button type="button" className="pn-grab" ref={focusRef(t.id)} aria-label={`Mover ${t.title}`} aria-describedby="tablero-ayuda"
                      aria-pressed={held?.id === t.id}
                      onKeyDown={(e) => onKey(e, t)} onBlur={() => onBlur(t)}
                      onPointerDown={(e) => onPointerDown(e, t)} onPointerMove={onPointerMove}
                      onPointerUp={(e) => endDrag(e, false)} onPointerCancel={(e) => endDrag(e, true)}>
                      Mover
                    </button>
                  )}
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
