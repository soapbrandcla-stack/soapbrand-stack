/* Errores de las funciones admin_crm_* → código corto para la URL (?error=…). Puro y probado. */

/** Los códigos que lanza la base con raise exception (el mensaje es exactamente el código). */
export const KNOWN = [
  'forbidden', 'custom_closed', 'reason_required', 'reopen_to_solicitud', 'quote_required', 'invalid_stage', 'quote_locked',
  'invalid_email', 'invalid_note', 'invalid_custom', 'invalid_customer', 'unknown_customer', 'unknown_custom',
  'invalid_quote', 'invalid_items', 'invalid_consent', 'invalid_preferences',
  // Pedidos (20261216120000_panel_pedidos.sql)
  'unknown_order', 'invalid_status', 'invalid_transition', 'tracking_required', 'refund_only', 'invalid_tracking',
  'not_refundable', 'invalid_refund', 'invalid_selection', 'invalid_export', 'invalid_query',
] as const;

/** Por igualdad: «invalid_customer» contiene «invalid_custom» y no debe confundirse. */
export function errorCode(message: string): string {
  const m = message.trim();
  return (KNOWN as readonly string[]).includes(m) ? m : 'error';
}
