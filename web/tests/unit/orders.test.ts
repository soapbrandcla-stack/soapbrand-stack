import { describe, expect, it } from 'vitest';
import {
  canMoveOrder, canRefund, canWriteOrders, csvCell, itemsSummary, ORDER_STATUSES, orderHistory, ordersCsv, parseOrderNumber,
  refundableCents, refundKey, shipDays, STATUS_LABEL, stripeTestUrl, TABS, isStripeTestKey, type OrderDetail,
} from '@/modules/orders/domain';

describe('estados de un pedido', () => {
  it('etiquetas en español para los estados del panel', () => {
    expect(STATUS_LABEL).toMatchObject({ paid: 'Pagado', preparing: 'Preparando', shipped: 'Enviado', delivered: 'Entregado', needs_attention: 'A revisar', refunded: 'Reembolsado' });
    for (const s of ORDER_STATUSES) expect(STATUS_LABEL[s], s).toBeTruthy();
  });

  it('pestañas: «Sin pagar» va aparte y al final', () => {
    expect(TABS[0]!.key).toBe('todos');
    expect(TABS.at(-1)!.key).toBe('sin-pagar');
  });

  it('camino: pagado → preparando → enviado → entregado; a revisar → preparando', () => {
    const o = (status: string, tracking: string | null = 'PK123') => ({ status: status as never, tracking_number: tracking });
    expect(canMoveOrder(o('paid'), 'preparing')).toEqual({ ok: true });
    expect(canMoveOrder(o('preparing'), 'shipped')).toEqual({ ok: true });
    expect(canMoveOrder(o('shipped'), 'delivered')).toEqual({ ok: true });
    expect(canMoveOrder(o('needs_attention'), 'preparing')).toEqual({ ok: true });
    expect(canMoveOrder(o('paid'), 'shipped')).toEqual({ ok: false, error: 'invalid_transition' });
    expect(canMoveOrder(o('preparing', null), 'shipped')).toEqual({ ok: false, error: 'tracking_required' });
    expect(canMoveOrder(o('preparing', '  '), 'shipped')).toEqual({ ok: false, error: 'tracking_required' });
    expect(canMoveOrder(o('needs_attention'), 'refunded')).toEqual({ ok: false, error: 'refund_only' });
    expect(canMoveOrder(o('delivered'), 'paid')).toEqual({ ok: false, error: 'invalid_transition' });
    expect(canMoveOrder(o('pending'), 'paid')).toEqual({ ok: false, error: 'invalid_transition' });
    expect(canMoveOrder(o('paid'), 'otro' as never)).toEqual({ ok: false, error: 'invalid_status' });
    expect(canMoveOrder(o('paid'), 'paid')).toEqual({ ok: true });
  });

  it('roles: escriben dueño y tienda; reembolsa solo el dueño', () => {
    expect([canWriteOrders('dueno'), canWriteOrders('tienda'), canWriteOrders('taller')]).toEqual([true, true, false]);
    expect([canRefund('dueno'), canRefund('tienda'), canRefund('taller')]).toEqual([true, false, false]);
  });
});

describe('números y resúmenes', () => {
  it('nº de pedido con o sin almohadilla', () => {
    expect(parseOrderNumber('1042')).toBe(1042);
    expect(parseOrderNumber('#1042')).toBe(1042);
    expect(parseOrderNumber('%231042')).toBe(1042);
    expect(parseOrderNumber('10a')).toBeNull();
    expect(parseOrderNumber('0')).toBeNull();
    expect(parseOrderNumber('99999999999999999999')).toBeNull();
  });

  it('piezas: una línea con su nombre; varias, cuántas', () => {
    expect(itemsSummary([{ product_name: 'Gorro Espuma', variant_label: 'ÚNICA', quantity: 1 }])).toBe('Gorro Espuma · ÚNICA');
    expect(itemsSummary([{ product_name: 'Lámina', variant_label: '', quantity: 1 }])).toBe('Lámina');
    expect(itemsSummary([{ product_name: 'A', variant_label: '', quantity: 2 }])).toBe('2 piezas');
    expect(itemsSummary([{ product_name: 'A', variant_label: '', quantity: 1 }, { product_name: 'B', variant_label: 'M', quantity: 1 }])).toBe('2 piezas');
    expect(itemsSummary([])).toBe('—');
  });

  it('envío medio en días con coma', () => {
    expect(shipDays(1.83)).toBe('1,8 días');
    expect(shipDays(1)).toBe('1 día');
    expect(shipDays(null)).toBe('—');
  });
});

describe('exportar CSV', () => {
  it('una celda que empieza por = + - @ (o tabulador) no se ejecuta como fórmula', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell('+34 600')).toBe("'+34 600");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell('Calle; 2')).toBe('"Calle; 2"');
    expect(csvCell('línea\nnueva')).toBe('"línea\nnueva"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(1042)).toBe('1042');
  });

  it('UTF-8 con BOM, punto y coma, importes en euros con coma', () => {
    const csv = ordersCsv([{
      number: 1042, created_at: '2026-12-14T22:51:00Z', status: 'needs_attention', full_name: '=Iker', email: 'iker@correo.es', phone: '+34 600',
      address: { line1: 'C/ Ejemplo 12', line2: null, postal_code: '08001', city: 'Barcelona', province: 'Barcelona' }, zone: 'peninsula',
      lines: [{ product_name: 'Pañuelo', variant_label: '', quantity: 1 }], total_cents: 7800, refunded_cents: 0, tracking_number: null, carrier: null,
    }]);
    expect(csv.startsWith('﻿')).toBe(true);
    const [head, row] = csv.slice(1).split('\r\n');
    expect(head!.split(';')[0]).toBe('Nº');
    expect(row).toContain("'=Iker");
    expect(row).toContain("'+34 600");
    expect(row).toContain('78,00');
    expect(row).toContain('14/12/2026 23:51');
    expect(row).toContain('A revisar');
  });
});

describe('reembolsos', () => {
  it('solo con clave de Stripe de prueba', () => {
    expect(isStripeTestKey('sk_test_abc')).toBe(true);
    expect(isStripeTestKey('sk_live_abc')).toBe(false);
    expect(isStripeTestKey('rk_test_abc')).toBe(false);
    expect(isStripeTestKey(undefined)).toBe(false);
    expect(isStripeTestKey('')).toBe(false);
  });

  it('lo que queda por devolver y la clave de idempotencia', () => {
    expect(refundableCents({ status: 'needs_attention', paid_amount_cents: 7800, refunded_cents: 0 })).toBe(7800);
    expect(refundableCents({ status: 'delivered', paid_amount_cents: 7800, refunded_cents: 1800 })).toBe(6000);
    expect(refundableCents({ status: 'refunded', paid_amount_cents: 7800, refunded_cents: 7800 })).toBe(0);
    expect(refundableCents({ status: 'pending', paid_amount_cents: null, refunded_cents: 0 })).toBe(0);
    expect(refundKey('o1', 7800, 1)).toBe('refund-o1-7800-1');
  });

  it('«Ver en Stripe» va al panel de pruebas', () => {
    expect(stripeTestUrl('pi_123')).toBe('https://dashboard.stripe.com/test/payments/pi_123');
    expect(stripeTestUrl(null)).toBeNull();
    expect(stripeTestUrl('pi_1"><script>')).toBeNull();
  });
});

describe('historial', () => {
  it('deriva creado y pagado de las fechas y ordena con los eventos guardados', () => {
    const o = {
      created_at: '2026-12-14T22:15:00Z', paid_at: '2026-12-14T22:51:00Z', paid_amount_cents: 7800, status: 'needs_attention',
      events: [{ at: '2026-12-15T08:02:00Z', kind: 'nota', body: 'Nota interna actualizada.', actor: 'Albert' }],
    } as unknown as OrderDetail;
    const h = orderHistory(o);
    expect(h.map((e) => e.body)).toEqual([
      'Pedido creado y piezas reservadas.',
      'Stripe confirma el pago de 78 €. Estado: a revisar.',
      'Nota interna actualizada. — Albert',
    ]);
  });
});
