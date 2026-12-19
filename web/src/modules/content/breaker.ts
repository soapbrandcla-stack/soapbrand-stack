/*
 * Cortacircuitos mínimo para la lectura de textos de la tienda: tras un fallo,
 * «abierto» durante `coolMs` (no se vuelve a llamar y se usan los textos del
 * código). Vive en el módulo, así que vale por proceso. Puro y probado.
 */
export type Breaker = { isOpen: () => boolean; trip: () => void };

export function breaker(coolMs: number, now: () => number = Date.now): Breaker {
  let until = 0;
  return {
    isOpen: () => now() < until,
    trip: () => {
      until = now() + coolMs;
    },
  };
}
