import Link from 'next/link';
import { isDemo } from '@/modules/catalog/source';
import { confirmWaitlistAction } from '@/modules/drops/store-actions';

export const dynamic = 'force-dynamic';
// El enlace lleva un token de un solo uso: ni se indexa ni se manda como referente.
export const metadata = { title: 'Confirmar el aviso', robots: { index: false }, referrer: 'no-referrer' as const };

const TOKEN = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const RESULT: Record<string, [string, string]> = {
  ok: ['Aviso confirmado', 'Listo: te escribiremos cuando abra este drop, y solo para eso. Cada correo lleva un enlace para darte de baja.'],
  closed: ['Este drop ya no tiene lista de espera', 'Ya ha abierto (o está en el archivo), así que no te hemos apuntado. Pásate por la web.'],
  invalid: ['Ese enlace ya no vale', 'Caduca a las 48 horas y solo sirve una vez. Si quieres el aviso, vuelve a pedirlo en la página del drop.'],
  error: ['No hemos podido confirmarlo', 'Inténtalo de nuevo en un momento.'],
  demo: ['Modo demo', 'Aquí no se guarda nada ni se confirma nada.'],
};

type Search = { t?: string; estado?: string; drop?: string };

/**
 * Segundo paso del doble opt-in. Abrir el enlace no confirma nada: hace falta
 * pulsar el botón (POST), para que los antivirus que abren los enlaces del
 * correo no apunten a nadie sin que lo sepa.
 */
export default async function Confirmar({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const result = sp.estado ? RESULT[sp.estado] ?? RESULT.error! : null;
  const token = sp.t && TOKEN.test(sp.t) ? sp.t : null;
  const drop = sp.drop && SLUG.test(sp.drop) ? sp.drop : null;
  return (
    <div className="tk-sheet">
      {result ? (
        <>
          <h1>{result[0]}</h1>
          <p className="tk-lede" role={sp.estado === 'ok' ? 'status' : 'alert'}>{result[1]}</p>
          <p><Link className="tk-btn" href={drop ? `/drops/${drop}` : '/drops'}>{drop ? 'Volver al drop' : 'Ver los drops'}</Link></p>
        </>
      ) : token ? (
        <>
          <h1>Confirmar el aviso</h1>
          <p className="tk-lede">Pulsa el botón para confirmar que quieres que te avisemos por correo cuando abra el drop. Solo para eso.</p>
          {isDemo() && <p className="x-note">Modo demo: no se guarda nada.</p>}
          <form action={confirmWaitlistAction}>
            <input type="hidden" name="t" value={token} />
            <button type="submit" className="x-cta">Confirmar el aviso</button>
          </form>
          <p className="tk-note">Si no lo pediste tú, cierra esta página: sin confirmar no te apuntamos y la petición se borra a las 48 horas.</p>
        </>
      ) : (
        <>
          <h1>{RESULT.invalid![0]}</h1>
          <p className="tk-lede" role="alert">{RESULT.invalid![1]}</p>
          <p><Link className="tk-btn" href="/drops">Ver los drops</Link></p>
        </>
      )}
    </div>
  );
}
