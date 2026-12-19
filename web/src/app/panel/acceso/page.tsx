import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EnrollStep } from '@/components/panel/EnrollStep';
import { isDemo } from '@/modules/catalog/source';
import { requestCode, startEnrollment, verifyAppCode, verifyEmailCode } from '@/modules/panel/access';
import { currentStaff } from '@/modules/panel/auth';
import '../panel.css';

export const metadata: Metadata = { title: 'Acceso · Panel', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const ERRORES: Record<string, string> = {
  email: 'Ese email no parece un email.',
  codigo: 'Código incorrecto o caducado. Prueba otra vez.',
  espera: 'Demasiados intentos. Espera un minuto antes de pedir otro código.',
  sesion: 'La sesión ha caducado. Empieza de nuevo.',
  equipo: 'Ese usuario no está en el equipo. Si debería, habla con el dueño.',
};

export default async function Acceso({ searchParams }: { searchParams: Promise<{ paso?: string; email?: string; error?: string; salida?: string }> }) {
  if (isDemo() || (await currentStaff())) redirect('/panel');
  const { paso, email = '', error, salida } = await searchParams;
  return (
    <div className="pn">
      <main className="pn-door">
        <div className="pn-card">
          <div className="pn-brand">
            <span className="pn-dot" aria-hidden="true" />
            <span><b>SOAPBRXND</b><span className="pn-m">Expediente interno</span></span>
          </div>
          <div>
            <h1 className="pn-door-title">Solo personal.</h1>
            <p className="pn-dim pn-flat">Si no trabajas aquí, enhorabuena.</p>
          </div>
          {error && <p className="pn-note is-bad" role="alert">{ERRORES[error] ?? ERRORES.sesion}</p>}
          {salida && !error && <p className="pn-note" role="status">Sesión cerrada.</p>}

          {!paso && (
            <form action={requestCode} className="pn-field pn-gap">
              <label className="pn-field"><span className="pn-m">Email de trabajo</span><input className="pn-in" type="email" name="email" required autoComplete="email" /></label>
              <button className="pn-btn is-main" type="submit">Continuar</button>
            </form>
          )}

          {paso === 'correo' && (
            <form action={verifyEmailCode} className="pn-field pn-gap">
              <p className="pn-flat">Si {email || 'ese email'} es del equipo, le acaba de llegar un código de 6 cifras.</p>
              <input type="hidden" name="email" value={email} />
              <label className="pn-field"><span className="pn-m">Código del correo</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
              <button className="pn-btn is-main" type="submit">Seguir</button>
              <Link className="pn-m" href="/panel/acceso">Usar otro email</Link>
            </form>
          )}

          {paso === 'app' && (
            <form action={verifyAppCode} className="pn-field pn-gap">
              <label className="pn-field"><span className="pn-m">Código de tu app de autenticación</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
              <button className="pn-btn is-main" type="submit">Entrar</button>
            </form>
          )}

          {paso === 'alta' && <EnrollStep start={startEnrollment} verify={verifyAppCode} />}

          <p className="pn-dim pn-small">Acceso con email y dos códigos: el del correo y el de tu app.</p>
        </div>
      </main>
    </div>
  );
}
