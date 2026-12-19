import { CONTACTO } from '@/data/expediente';
import { notFound } from 'next/navigation';
import { formatEuros } from '@/lib/money';
import type { ShippingRates } from '@/modules/checkout/quote';
import { shopShipping } from '@/modules/settings/shop';

// El primer párrafo de «Envíos» lleva los importes de Ajustes (los que cobra el checkout).
const SHIPPING_LINE = '{envio}';
const shippingLine = (r: ShippingRates) =>
  `Península: 48–72 h laborables, ${formatEuros(r.peninsula.priceCents)} (gratis desde ${formatEuros(r.peninsula.freeFromCents!)}). Baleares: 3–5 días, ${formatEuros(r.baleares.priceCents)}.`;

const DOCS: Record<string, [string, string[]]> = {
  envios: ['Envíos', [SHIPPING_LINE, 'Las láminas viajan en tubo rígido y la tela, enrollada.', 'De momento no enviamos a Canarias, Ceuta ni Melilla.']],
  devoluciones: ['Devoluciones', ['Tienes 14 días naturales desde la entrega para desistir de la compra, sin dar motivos.', 'La tela cortada a medida y las piezas personalizadas no admiten desistimiento.']],
  condiciones: ['Condiciones de venta', ['Precios en euros con IVA incluido. El contrato se perfecciona con la confirmación del pago.']],
  privacidad: ['Privacidad', [
    `Responsable: SOAPBRXND. Titular: [PENDIENTE]. NIF: [PENDIENTE]. Domicilio: [PENDIENTE]. Contacto: ${CONTACTO.email}.`,
    'Pedidos: tu nombre, email, teléfono y dirección para cobrar, preparar y enviar lo que compras. Base legal: el contrato de compra (art. 6.1.b RGPD).',
    'Lista de espera: tu email para avisarte del drop al que te apuntas. Primero te mandamos un correo para que lo confirmes; hasta que no lo confirmas no te apuntamos. Solo te escribimos sobre otras cosas si marcas aparte la casilla de comunicaciones. Base legal: tu consentimiento (art. 6.1.a), que puedes retirar cuando quieras con el enlace de baja de cada correo o escribiéndonos.',
    'Registros técnicos de seguridad: para frenar abusos (probar llaves de drop a ciegas o apuntar emails en masa a la lista de espera) guardamos, con la hora de cada intento, una huella de tu red y de tu sesión en el navegador. No guardamos tu IP: la huella se calcula con una clave secreta y no permite sacarla. Base legal: nuestro interés legítimo en proteger la tienda y a quien la usa (art. 6.1.f); puedes oponerte.',
    'Solicitudes de customs y encargos: lo que nos cuentas en el formulario o por correo, para darte precio y plazo y, si hay encargo, hacerlo, cobrarlo y entregarlo. Base legal: medidas precontractuales y contrato (art. 6.1.b).',
    'Gestión de clientes: guardamos en una ficha por email tus pedidos, encargos, lista de espera y las notas internas del equipo, para atenderte bien y organizar el trabajo. Con esos datos hacemos agrupaciones internas (por ejemplo, quién repite o quién encarga customs). No tomamos decisiones automáticas que te afecten. Base legal: nuestro interés legítimo en gestionar la relación con clientes (art. 6.1.f); puedes oponerte.',
    'Quién más los trata, por encargo nuestro: Supabase (base de datos), Vercel (alojamiento de la web), Stripe (pagos) y Resend (envío de correos). No vendemos ni cedemos tus datos.',
    'Cuánto tiempo: los pedidos y sus importes, el tiempo que exige la ley para las facturas y la contabilidad (6 años). Las solicitudes que no terminan en encargo, como máximo 12 meses. La lista de espera, hasta que te des de baja o, como mucho, 6 meses después de que el drop pase al archivo (plazo propuesto: [PENDIENTE] de confirmar por el titular); si no confirmas el correo, la petición se borra a las 48 horas. Los registros técnicos de seguridad, 24 horas. Si pides borrar tus datos, anonimizamos tu ficha, tus pedidos y tus encargos y solo conservamos los importes.',
    `Tus derechos: puedes pedir ver, corregir o borrar tus datos, oponerte, limitar su uso, llevártelos y retirar tu consentimiento, escribiendo a ${CONTACTO.email}. Si crees que no lo hacemos bien, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`,
  ]],
  cookies: ['Cookies', [
    'Solo usamos cookies técnicas, necesarias para lo que nos pides: la bolsa y el pedido en curso. No hay analítica ni publicidad.',
    'sbx_llaves: si canjeas una llave de acceso anticipado, guarda el permiso para comprar las piezas de ese drop. Dura 24 horas (o menos, si el drop abre antes o la llave caduca antes). Solo la lee el servidor.',
    'sbx_sesion: un número aleatorio que se crea al usar una llave, para frenar a quien prueba llaves a ciegas. Dura 24 horas. Solo la lee el servidor.',
  ]],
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
  const rates = d[1].includes(SHIPPING_LINE) ? await shopShipping() : null;
  const paragraphs = rates ? d[1].map((t) => (t === SHIPPING_LINE ? shippingLine(rates) : t)) : d[1];
  return (
    <div className="tk-sheet">
      <h1>{d[0]}</h1>
      {paragraphs.map((t) => <p key={t}>{t}</p>)}
      <p className="tk-note">Texto provisional. Debe revisarlo un profesional antes de vender: es obligatorio en España.</p>
    </div>
  );
}
