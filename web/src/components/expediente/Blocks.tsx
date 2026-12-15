import { Foto } from './Foto';
import Link from 'next/link';
import { COLECCIONES } from '@/data/colecciones';
import { FRANJA } from '@/data/expediente';
import type { Drop } from '@/modules/catalog/domain';

export function Franja() {
  const text = `${FRANJA.join(' · ')} · `;
  return <div className="x-run" aria-hidden="true"><div>{text}{text}{text}{text}</div></div>;
}

export function Carpetas() {
  return (
    <div className="x-folders">
      {COLECCIONES.map((c) => (
        <Link key={c.slug} href={`/colecciones/${c.slug}`} className="x-folder">
          <span className="x-card-top x-mono"><span>CARPETA {c.carpeta}</span><span>{c.piezas.length} {c.piezas.length === 1 ? 'PIEZA' : 'PIEZAS'}</span></span>
          <span className="x-folder-pic"><Foto foto={c.looks[0]} sizes="(min-width: 760px) 50vw, 100vw" /></span>
          <strong>{c.nombre}</strong>
        </Link>
      ))}
    </div>
  );
}

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }).toUpperCase() : '[FECHA DEL DROP]');

/** La lavadora: el próximo drop, cerrado con contraseña (llave) o anunciado. */
export function Lavadora({ drop }: { drop: Drop | null }) {
  return (
    <section className="x-sec x-washer" aria-labelledby="lavadora">
      <div className="x-door" aria-hidden="true"><div><i /></div></div>
      <div className="x-washer-txt">
        <p className="x-mono">DROPS · LA LAVADORA · <span className="x-red">PRÓXIMO: {drop ? `${drop.number} ${drop.name.toUpperCase()} · ${fecha(drop.opensAt)}` : '[FECHA DEL DROP]'}</span></p>
        <h2 id="lavadora">Cerrada con contraseña.</h2>
        <p className="x-lede">Lo nuevo centrifuga aquí antes de salir. La contraseña llega por la newsletter. No me la pidas por DM.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {drop && <Link className="x-cta" href={`/drops/${drop.slug}`}>Tengo la contraseña</Link>}
          <Link className="x-ghost" href="/customs?tema=newsletter">No la tengo: avisadme</Link>
        </div>
      </div>
    </section>
  );
}

export function CustomsCta() {
  return (
    <section className="x-custom" aria-label="Customs">
      <div>
        <p className="x-mono" style={{ color: 'inherit', marginBottom: 10 }}>06 CUSTOMS</p>
        <p className="big">¿Quieres algo <span className="x-script">solo tuyo?</span></p>
      </div>
      <Link href="/customs">Abrir solicitud de custom</Link>
    </section>
  );
}
