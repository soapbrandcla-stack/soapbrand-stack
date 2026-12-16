import { MOVE_ERROR_TEXT } from '@/modules/crm/domain';

const AVISOS: Record<string, string> = {
  demo: MOVE_ERROR_TEXT.demo,
  guardado: 'Guardado.',
  nota: 'Nota añadida.',
  fase: 'Fase cambiada.',
  creado: 'Encargo abierto. Ahora, el briefing.',
  consentimiento: 'Consentimiento retirado. Ya no se le escribirá.',
  borrado: 'Datos personales borrados, también los de sus customs. Los importes se conservan para las facturas.',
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
  error: 'No se ha podido guardar. Inténtalo otra vez; si sigue, avisa.',
};

/** Mensaje de vuelta de una acción (?aviso=… / ?error=…). */
export function Flash({ aviso, error }: { aviso?: string; error?: string }) {
  if (error) {
    const line = /^linea_(\d+)$/.exec(error);
    const text = line ? `Revisa la línea ${line[1]} del presupuesto: falta el concepto o el importe no se entiende.` : ERRORES[error] ?? ERRORES.error;
    return <p className="pn-note is-bad" role="alert">{text}</p>;
  }
  if (aviso && AVISOS[aviso]) return <p className="pn-note" role="status">{AVISOS[aviso]}</p>;
  return null;
}
