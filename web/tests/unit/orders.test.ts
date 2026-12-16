import { describe, expect, it } from 'vitest';
import {
  canMoveOrder, canRefund, canWriteOrders, csvCell, itemsSummary, mailtoCustomer, moveIsMain, ORDER_STATUSES, orderAlert, orderHistory,
  ordersCsv, parseOrderIds, parseOrderNumber, refundableCents, refundKey, shipDays, STATUS_LABEL, stripeTestUrl, TABS, isStripeTestKey, type OrderDetail,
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
    // Un «%» suelto no rompe la página (404 del panel, no «Se ha atascado»).
    expect(parseOrderNumber('%')).toBeNull();
    expect(parseOrderNumber('%E0%A4%A')).toBeNull();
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
    expect(csvCell(' =1+1')).toBe("' =1+1");
    expect(csvCell('  @x')).toBe("'  @x");
    expect(csvCell(' Calle')).toBe(' Calle');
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

describe('ficha: aviso de «a revisar» y botón principal', () => {
  const base = { status: 'needs_attention' as const, paid_amount_cents: 7800, total_cents: 7800, stock_taken: false as boolean | null, attention_text: null };

  it('cobrado sin stock: lo dice y avisa de que pasar a «Preparando» no cambia el stock', () => {
    const a = orderAlert(base)!;
    expect(a.title).toBe('Cobrado sin stock.');
    expect(a.text).toMatch(/solo si tienes otra pieza/);
  });

  it('cobrado con otro importe (sí descontó): lo dice con las dos cifras', () => {
    expect(orderAlert({ ...base, stock_taken: true, paid_amount_cents: 7700 })).toMatchObject({ title: 'Cobrado con otro importe.' });
    expect(orderAlert({ ...base, stock_taken: true, paid_amount_cents: 7700 })!.text).toMatch(/77,00 €.*78,00 €/);
  });

  it('sin aviso si no está a revisar', () => {
    expect(orderAlert({ ...base, status: 'paid' })).toBeNull();
  });

  it('«Pasar a «Preparando»» no es la acción principal si no consta que el pedido tenga su pieza', () => {
    expect(moveIsMain({ status: 'needs_attention', stock_taken: false }, false)).toBe(false);
    expect(moveIsMain({ status: 'needs_attention', stock_taken: null }, false)).toBe(false);
    expect(moveIsMain({ status: 'needs_attention', stock_taken: true }, false)).toBe(true);
    expect(moveIsMain({ status: 'needs_attention', stock_taken: true }, true)).toBe(false);
    expect(moveIsMain({ status: 'paid', stock_taken: true }, true)).toBe(true);
  });
});

describe('escribir al cliente', () => {
  it('el email va codificado: no se cuela un CC ni otros campos', () => {
    const href = mailtoCustomer('ana@x.es?cc=otro%40mal.com&x=', 1042);
    expect(href.startsWith('mailto:ana%40x.es%3Fcc%3Dotro%2540mal.com%26x%3D?subject=')).toBe(true);
    expect(href.match(/\?/g)).toHaveLength(1);
    expect(mailtoCustomer('ana@x.es', 7)).toBe(`mailto:ana%40x.es?subject=${encodeURIComponent('Tu pedido #7 en SOAPBRXND')}`);
  });
});

describe('selección de pedidos (etiquetas y CSV)', () => {
  it('?ids=a&ids=b o ?ids=a,b; solo ids con forma de serlo; como mucho 300', () => {
    const u = '6f1c2a4e-1b2c-4d3e-8f90-123456789abc';
    expect(parseOrderIds([u, 'o-1042,o-1045', 'x; drop', ''])).toEqual([u, 'o-1042', 'o-1045']);
    expect(parseOrderIds(undefined)).toEqual([]);
    expect(parseOrderIds(Array.from({ length: 400 }, (_, i) => `o-${i}`))).toHaveLength(300);
  });
});
