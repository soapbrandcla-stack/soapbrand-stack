'use client';
/*
 * Primera vez: alta de la app de autenticación. El QR se pide con un botón
 * (POST a una acción de servidor), no al cargar la página: recargar o
 * precargar no anula ni crea factores.
 */
import { useActionState } from 'react';
import type { EnrollState } from '@/modules/panel/access';

const ERRORES: Record<NonNullable<EnrollState['error']>, string> = {
  sesion: 'La sesión ha caducado. Empieza de nuevo.',
  equipo: 'Ese usuario no está en el equipo. Si debería, habla con el dueño.',
  ya: 'Ya tienes una app de autenticación. Entra con su código; si la has perdido, habla con el dueño.',
};

export function EnrollStep({ start, verify }: {
  start: (prev: EnrollState, f: FormData) => Promise<EnrollState>;
  verify: (f: FormData) => Promise<void>;
}) {
  const [state, action, pending] = useActionState(start, {});
  if (!state.factor) {
    return (
      <form action={action} className="pn-field pn-gap">
        {state.error && <p className="pn-note is-bad" role="alert">{ERRORES[state.error]}</p>}
        <p className="pn-flat">Primera vez: vamos a vincular tu app de autenticación (Google Authenticator, 1Password, Authy…).</p>
        <button className="pn-btn is-main" type="submit" disabled={pending}>Mostrar el código QR</button>
      </form>
    );
  }
  const { factor } = state;
  return (
    <form action={verify} className="pn-field pn-gap">
      <p className="pn-flat">Escanea esto con tu app de autenticación.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="pn-qr" src={factor.qr} alt="Código QR para la app de autenticación" />
      <p className="pn-dim pn-small">¿Sin cámara? Clave: <span className="pn-mono pn-break">{factor.secret}</span></p>
      <input type="hidden" name="alta" value="1" />
      <input type="hidden" name="factor" value={factor.id} />
      <label className="pn-field"><span className="pn-m">Código que muestra la app</span><input className="pn-in pn-mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required /></label>
      <button className="pn-btn is-main" type="submit">Activar y entrar</button>
    </form>
  );
}
