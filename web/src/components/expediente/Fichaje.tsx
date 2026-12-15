'use client';
import { useNow } from '@/lib/use-now';

/** Horas desde las 09:00 de hoy, en «6H 12MIN». Antes de las 9, cero. */
export function horasFichadas(now: Date): string {
  const mins = Math.max(0, (now.getHours() - 9) * 60 + now.getMinutes());
  return `${Math.floor(mins / 60)}H ${String(mins % 60).padStart(2, '0')}MIN`;
}

/* Reloj de fichar de la barra superior. En el servidor no pinta horas (cada visitante tiene su hora). */
export function Fichaje() {
  const ms = useNow(30_000);
  const now = ms === null ? null : new Date(ms);
  return (
    <span>
      <span className="x-red" aria-hidden="true">● </span>
      {/* Antes de saber la hora del visitante, el mismo texto con «--»: la barra no cambia de alto al hidratar (CLS). */}
      FICHADO 09:00 · LLEVO {now ? horasFichadas(now) : '--H --MIN'} ODIANDO ESTO
    </span>
  );
}
