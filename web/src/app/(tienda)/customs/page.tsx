import Link from 'next/link';
import { CONTACTO } from '@/data/expediente';
import { sendCustom } from '@/modules/customs/actions';
import { TIPOS_CUSTOM } from '@/modules/customs/form';

export const metadata = { title: 'Customs', description: 'Pide una pieza hecha solo para ti. La haré. A regañadientes.', alternates: { canonical: '/customs' } };

const ERRORES: Record<string, string> = {
  email: 'Ese email no parece un email. Revísalo.',
  texto: 'Cuéntame un poco más (al menos una frase) de lo que quieres.',
  largo: 'Demasiado texto. Resúmelo: yo tampoco quiero leerlo todo.',
  tipo: 'Elige qué es de la lista.',
  campos: 'Algún campo es demasiado largo. Acórtalo y vuelve a enviarlo.',
  limite: `Hemos recibido varias solicitudes seguidas y no hemos guardado esta. Prueba más tarde o escríbeme a ${CONTACTO.email}.`,
  correo: `No he podido enviar el formulario. Escríbeme directamente a ${CONTACTO.email}.`,
};

export default async function Customs({ searchParams }: { searchParams: Promise<{ enviado?: string; error?: string; tema?: string }> }) {
  const { enviado, error, tema } = await searchParams;
  const tipo = tema === 'newsletter' ? 'Newsletter / contraseña de drops' : '';
  return (
    <>
      <p className="x-mono">06 CUSTOMS · SOLICITUD DE TRABAJO NO DESEADO</p>
      <h1>¿Quieres algo <span className="x-script x-red" style={{ fontSize: '1.4em' }}>solo tuyo?</span></h1>
      <p className="x-lede">Prendas a medida, piezas para eventos, arreglos y diseño gráfico. Cuéntame qué quieres y te contesto con precio y plazo. Si es para ayer, la respuesta es no.</p>
      {enviado && <p className="x-note" role="status">Recibido. Lo leeré cuando me recupere. Te escribo a tu email.</p>}
      {error && <p className="x-note is-bad" role="alert">{ERRORES[error] ?? ERRORES.correo}</p>}
      <form action={sendCustom} className="x-form" style={{ marginTop: 24 }}>
        <label>Nombre<input name="nombre" autoComplete="name" maxLength={120} /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} /></label>
        <label>Qué es
          <select name="tipo" defaultValue={tipo}>
            <option value="">Elige uno</option>
            {TIPOS_CUSTOM.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Presupuesto aproximado<input name="presupuesto" inputMode="decimal" placeholder="€" maxLength={60} /></label>
        <label className="wide">¿Qué quieres que te haga?<textarea name="texto" required minLength={10} maxLength={4000} /></label>
        {/* Campo trampa para bots: oculto a la vista y a los lectores de pantalla, fuera del orden del tabulador. */}
        <label className="tk-sr" aria-hidden="true">No rellenes esto<input name="web" tabIndex={-1} autoComplete="off" /></label>
        <div className="wide"><button type="submit" className="x-cta">Enviar (y que sea rápido)</button></div>
        <p className="wide x-privacy" id="privacidad-customs">
          <strong>Protección de datos.</strong> Responsable: SOAPBRXND ([PENDIENTE] titular y NIF). Usamos tu nombre, email y lo que
          nos cuentes para responder a tu solicitud y, si hay encargo, gestionarlo (medidas precontractuales y contrato).
          Se guardan en nuestra herramienta de clientes; si no hay encargo, se borran como máximo a los 12 meses.
          No los cedemos a nadie salvo a los proveedores que nos alojan y envían el correo. Puedes pedir verlos,
          corregirlos o borrarlos en {CONTACTO.email}. Más información en la <Link href="/legal/privacidad">política de privacidad</Link>.
        </p>
      </form>
      <p className="x-mono" style={{ marginTop: 20 }}>O POR EMAIL: <a href={`mailto:${CONTACTO.email}`}>{CONTACTO.email}</a></p>
    </>
  );
}
