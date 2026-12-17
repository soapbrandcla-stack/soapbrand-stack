import Link from 'next/link';
import { isDemo } from '@/modules/catalog/source';
import { withdrawWaitlistAction } from '@/modules/drops/store-actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Darme de baja del aviso', robots: { index: false }, referrer: 'no-referrer' as const };

const TOKEN = /^[0-9a-f-]{36}\.[0-9a-f]{64}$/;

const RESULT: Record<string, [string, string]> = {
  ok: ['Te hemos dado de baja', 'Ya no estás en la lista de espera de ese drop y no te escribiremos por él. Si estabas pendiente de confirmar, el enlace de confirmación ya no vale.'],
  invalid: ['Ese enlace no vale', 'Cópialo entero desde el correo. Si no funciona, escríbenos y te damos de baja a mano.'],
  no_disponible: ['Ahora mismo no podemos darte de baja', 'Inténtalo más tarde o escríbenos y te damos de baja a mano.'],
  error: ['No hemos podido darte de baja', 'Inténtalo de nuevo en un momento o escríbenos y lo hacemos a mano.'],
  demo: ['Modo demo', 'Aquí no se guarda nada ni se borra nada.'],
};

type Search = { t?: string; estado?: string };

/** Baja de la lista de espera desde el enlace de cualquiera de sus correos. Un botón, sin más preguntas. */
export default async function Baja({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const result = sp.estado ? RESULT[sp.estado] ?? RESULT.error! : null;
  const token = sp.t && TOKEN.test(sp.t) ? sp.t : null;
  return (
    <div className="tk-sheet">
      {result ? (
        <>
          <h1>{result[0]}</h1>
          <p className="tk-lede" role={sp.estado === 'ok' ? 'status' : 'alert'}>{result[1]}</p>
          <p><Link className="tk-btn" href="/drops">Ver los drops</Link></p>
        </>
      ) : token ? (
        <>
          <h1>Darme de baja del aviso</h1>
          <p className="tk-lede">Te quitamos de la lista de espera de este drop y no te escribiremos por él.</p>
          {isDemo() && <p className="x-note">Modo demo: no se borra nada.</p>}
          <form action={withdrawWaitlistAction}>
            <input type="hidden" name="t" value={token} />
            <button type="submit" className="x-cta">Darme de baja</button>
          </form>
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
