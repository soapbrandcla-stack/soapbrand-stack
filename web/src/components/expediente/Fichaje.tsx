'use client';
import { useEffect, useState } from 'react';

/** Horas desde las 09:00 de hoy, en «6H 12MIN». Antes de las 9, cero. */
export function horasFichadas(now: Date): string {
  const mins = Math.max(0, (now.getHours() - 9) * 60 + now.getMinutes());
  return `${Math.floor(mins / 60)}H ${String(mins % 60).padStart(2, '0')}MIN`;
}

/* Reloj de fichar de la barra superior. En el servidor no pinta horas (cada visitante tiene su hora). */
export function Fichaje() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <span>
      <span className="x-red" aria-hidden="true">● </span>
      FICHADO 09:00{now ? ` · LLEVO ${horasFichadas(now)} ODIANDO ESTO` : ''}
    </span>
  );
}
