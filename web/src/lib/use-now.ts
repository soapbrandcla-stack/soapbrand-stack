'use client';
import { useCallback, useSyncExternalStore } from 'react';

/** La hora redondeada al paso del reloj: estable entre lecturas del mismo paso (lo pide useSyncExternalStore). */
export function tick(stepMs: number, now: number = Date.now()): number {
  return now - (now % stepMs);
}

/**
 * Hora actual en milisegundos, refrescada cada `stepMs`. En el servidor (y al hidratar) devuelve `null`,
 * porque cada visitante tiene su hora: así no hay desajustes de hidratación ni setState dentro de un efecto.
 */
export function useNow(stepMs: number): number | null {
  const subscribe = useCallback((onChange: () => void) => {
    const t = setInterval(onChange, stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return useSyncExternalStore(subscribe, () => tick(stepMs), () => null);
}
