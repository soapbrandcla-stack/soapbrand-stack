import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isDemo } from '@/modules/catalog/source';
import { requestCode, verifyAppCode, verifyEmailCode } from '@/modules/panel/access';
import { currentStaff } from '@/modules/panel/auth';
import { supabaseUser } from '@/lib/supabase-server';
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

async function enroll(): Promise<{ id: string; qr: string; secret: string } | null> {
  const db = await supabaseUser();
  const { data: list } = await db.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.factor_type === 'totp' && f.status === 'unverified') await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Panel SOAPBRXND' });
  if (error || !data) return null;
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export default async function Acceso({ searchParams }: { searchParams: Promise<{ paso?: string; email?: string; error?: string; salida?: string }> }) {
  if (isDemo() || (await currentStaff())) redirect('/panel');
  const { paso, email = '', error, salida } = await searchParams;
  let factor: Awaited<ReturnType<typeof enroll>> = null;
  if (paso === 'alta') {
    factor = await enroll();
    if (!factor) redirect('/panel/acceso?error=sesion');
  }
  return (
    <div className="pn">
      <main className="pn-door">
        <div className="pn-card">
          <div className="pn-brand" style={{ padding: 0 }}>
            <span className="pn-dot" aria-hidden="true" />
            <span><b>SOAPBRXND</b><span className="pn-m">Expediente interno</span></span>
          </div>
          <div>
            <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 500 }}>Solo personal.</h1>
            <p className="pn-dim" style={{ margin: 0 }}>Si no trabajas aquí, enhorabuena.</p>
          </div>
          {error && <p className="pn-note is-bad" role="alert">{ERRORES[error] ?? ERRORES.sesion}</p>}
          {salida && !error && <p className="pn-note" role="status">Sesión cerrada.</p>}

          {!paso && (
            <form action={requestCode} className="pn-field" style={{ gap: 14 }}>
              <label className="pn-field"><span className="pn-m">Email de trabajo</span><input className="pn-in" type="email" name="email" required autoComplete="email" /></label>
              <button className="pn-btn is-main" type="submit">Continuar</button>
            </form>
          )}

          {paso === 'correo' && (
            <form action={verifyEmailCode} className="pn-field" style={{ gap: 14 }}>
              <p style={{ margin: 0 }}>Si {email || 'ese email'} es del equipo, le acaba de llegar un código de 6 cifras.</p>
              <input type="hidden" name="email" value={email} />
              <label className="pn-field"><span className="pn-m">Código del correo</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
              <button className="pn-btn is-main" type="submit">Seguir</button>
              <a className="pn-m" href="/panel/acceso">Usar otro email</a>
            </form>
          )}

          {paso === 'app' && (
            <form action={verifyAppCode} className="pn-field" style={{ gap: 14 }}>
              <label className="pn-field"><span className="pn-m">Código de tu app de autenticación</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
              <button className="pn-btn is-main" type="submit">Entrar</button>
            </form>
          )}

          {paso === 'alta' && factor && (
            <form action={verifyAppCode} className="pn-field" style={{ gap: 14 }}>
              <p style={{ margin: 0 }}>Primera vez: escanea esto con tu app de autenticación (Google Authenticator, 1Password, Authy…).</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="pn-qr" src={factor.qr} alt="Código QR para la app de autenticación" />
              <p className="pn-dim" style={{ margin: 0, fontSize: 13 }}>¿Sin cámara? Clave: <span className="pn-mono" style={{ wordBreak: 'break-all' }}>{factor.secret}</span></p>
              <input type="hidden" name="alta" value="1" />
              <input type="hidden" name="factor" value={factor.id} />
              <label className="pn-field"><span className="pn-m">Código que muestra la app</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
              <button className="pn-btn is-main" type="submit">Activar y entrar</button>
            </form>
          )}

          <p className="pn-dim" style={{ margin: 0, fontSize: 13 }}>Acceso con email y código en dos pasos. Las sesiones caducan a las 12 h.</p>
        </div>
      </main>
    </div>
  );
}
