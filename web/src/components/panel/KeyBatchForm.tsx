'use client';
/*
 * «Generar lote» de llaves. Los códigos llegan en la respuesta de la acción y se
 * enseñan UNA vez, con su CSV para descargar desde la misma respuesta (data:):
 * no se guardan en ningún sitio ni van en la URL. Al recargar, desaparecen.
 * Sin JS el formulario también funciona (React reenvía la acción y pinta el estado).
 */
import { useActionState } from 'react';
import { MOVE_ERROR_TEXT } from '@/modules/crm/domain';
import { formatKey, keysCsv } from '@/modules/drops/domain';
import { generateKeys, type KeysState } from '@/modules/drops/actions';

const ERR: Record<string, string> = {
  forbidden: MOVE_ERROR_TEXT.forbidden,
  unknown_drop: 'Ese drop no existe.',
  invalid_batch: 'Revisa el lote: nombre en mayúsculas con guiones (ST-TIKTOK), canal, de 1 a 1.000 usos por llave, de 1 a 500 llaves y caducidad futura.',
  batch_taken: 'Ese drop ya tiene un lote con ese nombre.',
  no_key_phase: 'Este drop no tiene fase de llave por delante: pon la fecha de llave antes de la apertura.',
  drop_archived: 'El drop ya está en el Archivo: no se generan llaves.',
  no_key_secret: 'Las llaves no están activas: falta configurar DROP_KEY_SECRET en el servidor. No se ha creado ninguna llave.',
  error: 'No se ha podido generar el lote. No se ha creado ninguna llave.',
};

export function KeyBatchForm({ dropId, slug, defaultExpires }: { dropId: string; slug: string; defaultExpires: string }) {
  const [state, action, pending] = useActionState<KeysState, FormData>(generateKeys, null);
  return (
    <div className="pn-stack pn-gap">
      {state?.demo && <p className="pn-note" role="status">{MOVE_ERROR_TEXT.demo} Aquí no se generan llaves.</p>}
      {state?.error && <p className="pn-note is-bad" role="alert">{ERR[state.error] ?? ERR.error}</p>}
      {state?.codes && state.batch && (
        <div className="pn-alert pn-keys-once" role="status">
          <div className="pn-stack">
            <strong>Solo se ven ahora.</strong>
            <span>Lote {state.batch}: {state.codes.length} {state.codes.length === 1 ? 'llave' : 'llaves'}. Cópialas o descarga el CSV antes de salir: la base solo guarda su huella y no se pueden recuperar. Si las pierdes, revoca este lote y genera otro con otro nombre.</span>
            <ol className="pn-keys" aria-label={`Llaves del lote ${state.batch}`}>
              {state.codes.map((c) => <li key={c} className="pn-mono">{formatKey(c)}</li>)}
            </ol>
            <a className="pn-btn" download={`llaves-${slug}-${state.batch}.csv`}
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(keysCsv(state.batch, state.codes))}`}>Descargar CSV de este lote</a>
          </div>
        </div>
      )}
      <form action={action} className="pn-form">
        <input type="hidden" name="id" value={dropId} />
        <input type="hidden" name="volver" value={slug} />
        <label className="pn-field"><span className="pn-m">Lote</span>
          <input className="pn-in pn-mono" name="lote" required maxLength={40} placeholder="ST-TIKTOK" autoComplete="off" /></label>
        <label className="pn-field"><span className="pn-m">Canal</span>
          <input className="pn-in" name="canal" required maxLength={40} placeholder="TikTok, Correo, En mano…" /></label>
        <label className="pn-field"><span className="pn-m">Cuántas llaves</span>
          <input className="pn-in" name="llaves" type="number" min={1} max={500} defaultValue={1} required /></label>
        <label className="pn-field"><span className="pn-m">Usos por llave</span>
          <input className="pn-in" name="usos" type="number" min={1} max={1000} defaultValue={1} required /></label>
        <label className="pn-field"><span className="pn-m">Caduca (hora de Madrid)</span>
          <input className="pn-in" name="caduca" type="datetime-local" defaultValue={defaultExpires} /></label>
        <div className="pn-field is-wide"><button className="pn-btn is-main" type="submit" disabled={pending}>{pending ? 'Generando…' : 'Generar lote'}</button></div>
      </form>
    </div>
  );
}
