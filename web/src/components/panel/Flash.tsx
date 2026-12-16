import { MOVE_ERROR_TEXT } from '@/modules/crm/domain';

const AVISOS: Record<string, string> = {
  demo: MOVE_ERROR_TEXT.demo,
  guardado: 'Guardado.',
  nota: 'Nota añadida.',
  fase: 'Fase cambiada.',
  creado: 'Encargo abierto. Ahora, el briefing.',
  consentimiento: 'Consentimiento retirado. Ya no se le escribirá.',
  borrado: 'Datos personales borrados, también los de sus customs. Los importes se conservan para las facturas.',
  estado: 'Estado del pedido cambiado.',
  seguimiento: 'Nº de seguimiento guardado.',
  enviado: 'Seguimiento guardado y pedido marcado como enviado.',
  enviados: 'Pedidos marcados como enviados.',
  reembolso_pedido: 'Reembolso pedido. El dueño lo revisa y lo hace por Stripe.',
  reembolsado: 'Reembolso hecho en Stripe (modo prueba) y apuntado en el pedido.',
  reembolso_en_curso: 'Stripe ha aceptado el reembolso (modo prueba) pero aún no lo ha hecho. Se apuntará cuando lo confirme.',
};

const ERRORES: Record<string, string> = {
  ...MOVE_ERROR_TEXT,
  quote_locked: 'El presupuesto ya no se puede cambiar: el encargo está entregado.',
  invalid_email: 'Ese email no parece un email.',
  invalid_note: 'La nota está vacía.',
  invalid_custom: 'Falta el título del encargo.',
  invalid_customer: 'Revisa los datos del cliente.',
  unknown_customer: 'Ese cliente no existe (o se borró).',
  unknown_custom: 'Ese encargo no existe.',
  invalid_quote: 'El presupuesto no cuadra: revisa las líneas (el total no puede ser negativo).',
  invalid_items: 'Revisa las piezas del encargo.',
  senal: 'La señal no se entiende. Escribe un importe, por ejemplo 250 o 1.250,50.',
  invalid_preferences: 'Revisa las preferencias: como mucho 20, con nombre y valor cortos.',
  invalid_consent: 'Elige cómo lo pidió el cliente.',
  confirmar: 'Para borrar, escribe BORRAR en la casilla.',
  unknown_order: 'Ese pedido no existe.',
  invalid_status: 'Ese estado no existe.',
  invalid_transition: 'Ese paso no toca: el camino es pagado → preparando → enviado → entregado.',
  tracking_required: 'Para marcarlo como enviado hace falta el nº de seguimiento.',
  refund_only: 'Un pedido solo pasa a «reembolsado» con un reembolso.',
  invalid_tracking: 'El nº de seguimiento no se entiende: letras, números, espacios, puntos o guiones.',
  not_refundable: 'No queda nada que devolver en este pedido.',
  invalid_refund: 'Ese importe no cuadra con lo cobrado.',
  invalid_selection: 'Marca al menos un pedido.',
  stripe_live: 'El panel solo hace reembolsos con la clave de prueba de Stripe (sk_test_). No se ha devuelto nada.',
  stripe_error: 'Stripe no ha hecho el reembolso. No se ha devuelto nada; si Stripe dio un estado, queda en el historial.',
  refund_pending: 'Ya hay un reembolso en curso en Stripe. Espera a que se confirme antes de pedir otro.',
  refund_retry: 'Stripe ha repetido un reembolso anterior que había fallado, y no se ha reabierto. No se ha devuelto nada: vuelve a pulsar «Reembolsar» para reintentarlo.',
  amount_changed: 'Lo que queda por devolver ha cambiado desde que lo confirmaste. Revisa el importe y vuelve a confirmar.',
  record_error: 'Stripe ha devuelto el dinero, pero no se ha podido apuntar. Repite el reembolso: no se devuelve dos veces.',
  no_payment_intent: 'Este pedido no tiene pago de Stripe enlazado. Hazlo desde el panel de Stripe.',
  error: 'No se ha podido guardar. Inténtalo otra vez; si sigue, avisa.',
};

/** Mensaje de vuelta de una acción (?aviso=… / ?error=…). */
export function Flash({ aviso, error, pedido }: { aviso?: string; error?: string; pedido?: string }) {
  if (error) {
    const line = /^linea_(\d+)$/.exec(error);
    const which = pedido && /^\d+$/.test(pedido) ? `Pedido #${pedido}: ` : '';
    const text = line ? `Revisa la línea ${line[1]} del presupuesto: falta el concepto o el importe no se entiende.` : which + (ERRORES[error] ?? ERRORES.error);
    return <p className="pn-note is-bad" role="alert">{text}</p>;
  }
  if (aviso && AVISOS[aviso]) return <p className="pn-note" role="status">{AVISOS[aviso]}</p>;
  return null;
}
