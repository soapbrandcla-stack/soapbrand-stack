import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Countdown } from '@/components/Countdown';
import { ProductCard } from '@/components/ProductCard';
import { Washer } from '@/components/Washer';
import { CONTACTO } from '@/data/expediente';
import { getCatalog, isDemo } from '@/modules/catalog/source';
import { waitlistConsentText } from '@/modules/drops/domain';
import { KEY_MESSAGES, WAITLIST_MESSAGES } from '@/modules/drops/store';
import { joinWaitlist, redeemKey } from '@/modules/drops/store-actions';
import { unlockedDrops } from '@/modules/drops/unlocked';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const d = (await getCatalog()).dropBySlug((await params).slug);
  return d ? { title: `${d.number} ${d.name}`, description: d.copy, alternates: { canonical: `/drops/${d.slug}` } } : {};
}

const PHASE_COPY: Record<string, string> = {
  llave: 'De momento solo abre con llave.', agotado: 'Agotado es agotado.', archivo: 'Este drop ya está en el archivo.',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });

type Search = { avisame?: string; llave?: string; demo?: string };

export default async function DropPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  const view = await getCatalog();
  const drop = view.dropBySlug((await params).slug);
  if (!drop) notFound();
  const sp = await searchParams;
  const phase = view.phaseOf(drop);
  const waiting = phase === 'anunciado' || phase === 'llave';
  const unlocked = phase === 'llave' && (await unlockedDrops()).has(drop.id);
  const demo = isDemo();
  const avisame = sp.avisame && (sp.avisame === 'demo' ? 'demo' : WAITLIST_MESSAGES[sp.avisame] ? sp.avisame : 'error');
  const llave = sp.llave && (KEY_MESSAGES[sp.llave] ? sp.llave : 'error');
  return (
    <>
      <div className="tk-drop-head">
        <Washer drop={drop} view={view} />
        <div>
          <h1>{drop.name}</h1>
          <p className="tk-lede">{drop.copy}</p>
          {PHASE_COPY[phase] && <p>{PHASE_COPY[phase]}</p>}
          {waiting && drop.opensAt && (<><p>Abre para todo el mundo el {day(drop.opensAt)}:</p><Countdown to={drop.opensAt} /></>)}
        </div>
      </div>

      {waiting && (
        <div className="x-drop-forms">
          {phase === 'llave' && (
            <section aria-labelledby="llave" className="x-form x-drop-form">
              <h2 id="llave" className="wide">Tengo llave</h2>
              {unlocked ? (
                <p className="wide x-note" role="status">Tu llave está activa: ya puedes comprar las piezas de este drop.</p>
              ) : (
                <>
                  <p className="wide x-privacy">Las llaves se reparten antes de cada drop. Con una puedes comprar antes de que abra para todo el mundo.</p>
                  {llave && (
                    <p className={'wide x-note' + (llave === 'ok' ? '' : ' is-bad')} role={llave === 'ok' ? 'status' : 'alert'}>
                      {KEY_MESSAGES[llave]}{sp.demo && ' Modo demo: aquí no hay llaves de verdad.'}
                    </p>
                  )}
                  <form action={redeemKey} className="wide x-drop-row">
                    <input type="hidden" name="drop" value={drop.slug} />
                    <label>Tu llave
                      <input name="llave" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder="K7MX2-QRPWZ" />
                    </label>
                    <button type="submit" className="x-cta">Usar llave</button>
                  </form>
                </>
              )}
            </section>
          )}

          <section aria-labelledby="avisame" className="x-form x-drop-form">
            <h2 id="avisame" className="wide">Avísame</h2>
            <p className="wide x-privacy">Te escribimos cuando abra este drop. Solo eso. Antes te mandamos un correo para que lo confirmes.</p>
            {demo && <p className="wide x-note">Modo demo: no se guarda nada.</p>}
            {avisame && avisame !== 'demo' && (
              <p className={'wide x-note' + (avisame === 'pendiente' ? '' : ' is-bad')} role={avisame === 'pendiente' ? 'status' : 'alert'}>{WAITLIST_MESSAGES[avisame]}</p>
            )}
            {avisame === 'demo' && <p className="wide x-note" role="status">Modo demo: no se ha guardado nada.</p>}
            <form action={joinWaitlist} className="wide x-drop-stack">
              <input type="hidden" name="drop" value={drop.slug} />
              <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} /></label>
              <label className="x-check">
                <input type="checkbox" name="consentimiento" value="1" required aria-describedby="privacidad-drop" />
                <span>{waitlistConsentText(drop.name)}</span>
              </label>
              {/* Campo trampa para bots: oculto a la vista y a los lectores de pantalla, fuera del orden del tabulador.
                  Nombre raro y autocompletado desactivado para que el navegador no lo rellene solo. */}
              <label className="tk-sr" aria-hidden="true">No rellenes esto<input name="hp_x7" tabIndex={-1} autoComplete="new-password" /></label>
              <div><button type="submit" className="x-cta">Avísame</button></div>
              <p className="x-privacy" id="privacidad-drop">
                <strong>Protección de datos.</strong> Responsable: SOAPBRXND ([PENDIENTE] titular y NIF). Usamos tu email solo para avisarte
                de este drop, porque nos das tu consentimiento al marcar la casilla y confirmarlo en el correo; puedes retirarlo cuando quieras
                con el enlace de baja de cada correo. Se guarda en nuestra herramienta de clientes y no lo cedemos a nadie salvo a los
                proveedores que nos alojan y envían el correo. Puedes pedir verlo, corregirlo o borrarlo en {CONTACTO.email}. Más información
                en la <Link href="/legal/privacidad">política de privacidad</Link>.
              </p>
            </form>
          </section>
        </div>
      )}

      <h2>Las piezas</h2>
      <div className="tk-rail">{view.productsOfDrop(drop.id).map((p) => <ProductCard key={p.id} product={p} view={view} />)}</div>
    </>
  );
}
