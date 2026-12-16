import { CONTACTO } from '@/data/expediente';
import { notFound } from 'next/navigation';

const DOCS: Record<string, [string, string[]]> = {
  envios: ['Envíos', ['Península: 48–72 h laborables, 4,90 € (gratis desde 100 €). Baleares: 3–5 días, 7,90 €.', 'Las láminas viajan en tubo rígido y la tela, enrollada.', 'De momento no enviamos a Canarias, Ceuta ni Melilla.']],
  devoluciones: ['Devoluciones', ['Tienes 14 días naturales desde la entrega para desistir de la compra, sin dar motivos.', 'La tela cortada a medida y las piezas personalizadas no admiten desistimiento.']],
  condiciones: ['Condiciones de venta', ['Precios en euros con IVA incluido. El contrato se perfecciona con la confirmación del pago.']],
  privacidad: ['Privacidad', [
    `Responsable: SOAPBRXND. Titular: [PENDIENTE]. NIF: [PENDIENTE]. Domicilio: [PENDIENTE]. Contacto: ${CONTACTO.email}.`,
    'Pedidos: tu nombre, email, teléfono y dirección para cobrar, preparar y enviar lo que compras. Base legal: el contrato de compra (art. 6.1.b RGPD).',
    'Lista de espera: tu email para avisarte del drop al que te apuntas. Solo te escribimos sobre otras cosas si marcas aparte la casilla de comunicaciones. Base legal: tu consentimiento (art. 6.1.a), que puedes retirar cuando quieras.',
    'Solicitudes de customs y encargos: lo que nos cuentas en el formulario o por correo, para darte precio y plazo y, si hay encargo, hacerlo, cobrarlo y entregarlo. Base legal: medidas precontractuales y contrato (art. 6.1.b).',
    'Gestión de clientes: guardamos en una ficha por email tus pedidos, encargos, lista de espera y las notas internas del equipo, para atenderte bien y organizar el trabajo. Con esos datos hacemos agrupaciones internas (por ejemplo, quién repite o quién encarga customs). No tomamos decisiones automáticas que te afecten. Base legal: nuestro interés legítimo en gestionar la relación con clientes (art. 6.1.f); puedes oponerte.',
    'Quién más los trata, por encargo nuestro: Supabase (base de datos), Vercel (alojamiento de la web), Stripe (pagos) y Resend (envío de correos). No vendemos ni cedemos tus datos.',
    'Cuánto tiempo: los pedidos y sus importes, el tiempo que exige la ley para las facturas y la contabilidad (6 años). Las solicitudes que no terminan en encargo, como máximo 12 meses. La lista de espera, hasta que pase el drop o te des de baja. Si pides borrar tus datos, anonimizamos tu ficha, tus pedidos y tus encargos y solo conservamos los importes.',
    `Tus derechos: puedes pedir ver, corregir o borrar tus datos, oponerte, limitar su uso, llevártelos y retirar tu consentimiento, escribiendo a ${CONTACTO.email}. Si crees que no lo hacemos bien, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`,
  ]],
  cookies: ['Cookies', ['Solo usamos cookies técnicas: la bolsa y el pedido en curso. No hay analítica ni publicidad.']],
  'aviso-legal': ['Aviso legal', ['Titular, NIF, domicilio y contacto: pendientes.']],
};

export function generateStaticParams() { return Object.keys(DOCS).map((doc) => ({ doc })); }
export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) {
  const d = DOCS[(await params).doc];
  return d ? { title: d[0], robots: { index: false } } : {};
}

export default async function Legal({ params }: { params: Promise<{ doc: string }> }) {
  const d = DOCS[(await params).doc];
  if (!d) notFound();
  return (
    <div className="tk-sheet">
      <h1>{d[0]}</h1>
      {d[1].map((t) => <p key={t}>{t}</p>)}
      <p className="tk-note">Texto provisional. Debe revisarlo un profesional antes de vender: es obligatorio en España.</p>
    </div>
  );
}
