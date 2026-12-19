/* Errores de las funciones admin_crm_* → código corto para la URL (?error=…). Puro y probado. */

/** Los códigos que lanza la base con raise exception (el mensaje es exactamente el código). */
export const KNOWN = [
  'forbidden', 'custom_closed', 'reason_required', 'reopen_to_solicitud', 'quote_required', 'invalid_stage', 'quote_locked',
  'invalid_email', 'invalid_note', 'invalid_custom', 'invalid_customer', 'unknown_customer', 'unknown_custom',
  'invalid_quote', 'invalid_items', 'invalid_consent', 'invalid_preferences',
  // Pedidos (20261216120000_panel_pedidos.sql)
  'unknown_order', 'invalid_status', 'invalid_transition', 'tracking_required', 'refund_only', 'invalid_tracking',
  'not_refundable', 'invalid_refund', 'invalid_selection', 'invalid_export', 'invalid_query',
  // Market y Pieza (20261216130000_panel_market.sql)
  'invalid_product', 'invalid_slug', 'invalid_name', 'text_too_long', 'invalid_reference', 'invalid_edition', 'invalid_cost', 'slug_taken',
  'unknown_product', 'slug_locked', 'support_locked', 'edition_exceeded', 'publish_incomplete', 'publish_no_stock', 'invalid_variant', 'invalid_options',
  'invalid_sku', 'invalid_price', 'sku_taken', 'variant_exists', 'unknown_variant', 'invalid_adjust', 'adjust_reason', 'below_reserved',
  'invalid_image', 'alt_required', 'too_many_images', 'unknown_image', 'invalid_order',
  // Colecciones y drops (20261216140000_panel_drops.sql)
  'dates_order', 'key_needs_open', 'key_needs_announce', 'archive_needs_open', 'publish_needs_date', 'invalid_drop', 'invalid_number',
  'number_taken', 'unknown_drop', 'archive_not_open', 'invalid_batch', 'batch_taken', 'no_key_phase', 'drop_archived', 'unknown_batch',
  'invalid_notice', 'invalid_date', 'key_collision', 'not_in_waitlist', 'no_key_secret',
  // Taller (20261217090000_panel_taller.sql)
  'unknown_work_order', 'invalid_work_order', 'invalid_origin', 'invalid_phase', 'work_done', 'ready_first', 'time_open', 'no_open_time',
  'time_overlap', 'invalid_time', 'time_too_long', 'time_open_in_order', 'unknown_material', 'invalid_material', 'unknown_staff',
  'time_beyond_elapsed', 'work_custom_closed',
  // Finanzas (20261218090000_panel_finanzas.sql)
  'invalid_expense', 'unknown_expense', 'invalid_period',
  // Contenido web (20261218100000_panel_contenido.sql)
  'unknown_content', 'content_html', 'content_too_long', 'content_required', 'nothing_to_publish', 'unknown_version', 'content_conflict',
  // Ajustes y equipo (20261219090000_panel_ajustes.sql)
  'settings_range', 'invalid_company', 'invalid_role', 'unknown_member', 'self_change', 'last_owner', 'invalid_invite', 'already_staff',
  'invite_exists', 'unknown_invite', 'invite_closed',
  // Customs, bloque 3: enlaces de pago (20261219100000_panel_customs_pagos.sql)
  'nothing_due', 'amount_mismatch', 'invalid_link', 'unknown_link',
  // Correos a segmentos: borradores (20261219110000_panel_campanas.sql)
  'campaign_segment', 'campaign_subject', 'campaign_body', 'campaign_html', 'unknown_campaign',
] as const;

/** Por igualdad: «invalid_customer» contiene «invalid_custom» y no debe confundirse. */
export function errorCode(message: string): string {
  const m = message.trim();
  return (KNOWN as readonly string[]).includes(m) ? m : 'error';
}
