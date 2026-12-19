/* Formulario de gasto → datos para admin_expense_save. Puro y probado. */
import { euroInput } from '@/modules/crm/forms';
import { CATEGORIES, type ExpenseCategory } from './domain';
import { vatCents } from './margin';

export type ExpenseData = {
  spent_on: string; concept: string; category: ExpenseCategory; total_cents: number; vat_cents: number; supplier: string | null; fixed: boolean;
};
export type FormResult<T> = { ok: true; data: T } | { ok: false; error: string };

const line = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** AAAA-MM-DD que existe de verdad (nada de 31 de febrero). */
export function realDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Gasto: fecha, concepto, categoría, importe con IVA, IVA soportado (vacío = 21 % incluido), proveedor y fijo mensual. */
export function readExpense(f: FormData): FormResult<ExpenseData> {
  const spent_on = line(f, 'fecha', 10);
  if (!realDate(spent_on)) return { ok: false, error: 'expense_date' };
  const concept = line(f, 'concepto', 160);
  const category = line(f, 'categoria', 20) as ExpenseCategory;
  if (!concept || !CATEGORIES.some((c) => c.key === category)) return { ok: false, error: 'invalid_expense' };
  const total = euroInput(line(f, 'importe', 20));
  if (total == null || total <= 0 || total > 100_000_000) return { ok: false, error: 'expense_amount' };
  const rawVat = line(f, 'iva', 20);
  const vat = rawVat ? euroInput(rawVat) : vatCents(total);
  if (vat == null || vat > total) return { ok: false, error: 'expense_vat' };
  return { ok: true, data: { spent_on, concept, category, total_cents: total, vat_cents: vat, supplier: line(f, 'proveedor', 120) || null, fixed: f.get('fijo') === 'on' } };
}
