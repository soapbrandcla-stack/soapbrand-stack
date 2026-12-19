import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Panel interno en modo demo (sin Supabase): datos de ejemplo del diseño, nada se guarda.
const PAGES = ['/panel', '/panel/clientes', '/panel/clientes/c-lucia', '/panel/customs', '/panel/customs?vista=lista', '/panel/customs/cu-gira', '/panel/customs/cu-gira/presupuesto', '/panel/customs/cu-boda/presupuesto', '/panel/customs/cu-alfombra?fase=perdido', '/panel/customs/cu-alfombra', '/panel/customs/cu-alfombra?aviso=enlace_creado', '/panel/customs/cu-boda', '/panel/customs/cu-gira?error=enlace_live', '/panel/customs/nuevo', '/panel/clientes/nuevo',
  '/panel/pedidos', '/panel/pedidos?estado=sin-pagar', '/panel/pedidos/1042', '/panel/pedidos/1042?reembolsar=1', '/panel/pedidos/1040',
  '/panel/pedidos/etiquetas?ids=o-1045,o-1042', '/panel/no-existe',
  '/panel/market', '/panel/market?estado=draft', '/panel/market?estado=out', '/panel/market?ajustar=1', '/panel/market/nueva',
  '/panel/market/hoodie-organic-fusion', '/panel/market/hoodie-organic-fusion?talla=nueva', '/panel/market/bolso-sweet-temptation',
  '/panel?ventas=7d', '/panel?ventas=12m', '/panel/colecciones', '/panel/colecciones/sweet-temptation', '/panel/colecciones/organic-fusion',
  '/panel/colecciones/nueva', '/panel/colecciones/sweet-temptation?aviso=aviso_programado',
  '/panel/taller', '/panel/taller/orden/ot-1', '/panel/taller/orden/ot-6', '/panel/taller/orden/nueva',
  '/panel/taller/orden/nueva?origen=pedido:o-1045', '/panel/taller/fichar', '/panel/taller/pedir', '/panel/taller/material/m-algodon',
  '/panel/finanzas', '/panel/finanzas?periodo=trimestre&ref=2026-12', '/panel/finanzas?periodo=mes&ref=2026-10', '/panel/finanzas/gastos',
  '/panel/finanzas/gastos?aviso=gasto_creado', '/panel/finanzas/gastos?error=expense_amount',
  '/panel/contenido', '/panel/contenido?seccion=colecciones', '/panel/contenido?seccion=bio', '/panel/contenido?seccion=customs',
  '/panel/contenido?seccion=micro', '/panel/contenido?seccion=legal', '/panel/contenido?seccion=micro&error=content_required&campo=micro.pago',
  '/panel/contenido?seccion=portada&aviso=borrador_guardado', '/panel/contenido/historial', '/panel/contenido/historial?seccion=legal',
  '/panel/contenido/vista-previa', '/panel/contenido/vista-previa?seccion=micro', '/panel/contenido/vista-previa?seccion=colecciones',
  '/panel/contenido/vista-previa?seccion=customs', '/panel/contenido/vista-previa?seccion=bio',
  '/panel/ajustes', '/panel/ajustes?invitar=1', '/panel/ajustes?persona=p-tienda', '/panel/ajustes?persona=p-albert', '/panel/ajustes?aviso=rol_cambiado',
  '/panel/ajustes?error=settings_range&campo=balearesCents', '/panel/ajustes?invitar=1&error=invalid_invite&campo=email',
  '/panel/ajustes?error=invalid_company&campo=taxId', '/panel/ajustes?error=last_owner',
  // Correos a segmentos (solo vista previa)
  '/panel/clientes?s=vip', '/panel/clientes/correo', '/panel/clientes/correo?segmento=vip', '/panel/clientes/correo?segmento=sleep&aviso=demo',
  '/panel/clientes/correo?segmento=all&error=campaign_html', '/panel/clientes/correo?segmento=rep&aviso=prueba_demo',
  '/panel/clientes/correo?borrador=00000000-0000-4000-8000-000000000000'];

for (const path of PAGES) {
  test(`panel ${path}: carga sin la cabecera de la tienda y sin fallos graves de accesibilidad`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Panel' })).toBeVisible();
    await expect(page.locator('.x-top')).toHaveCount(0);
    await expect(page.locator('.pn-banner', { hasText: 'MODO DEMO' })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect(serious, serious.join('\n')).toEqual([]);
  });
}

test('clientes: los segmentos filtran y la ficha une pedidos, customs y notas', async ({ page }) => {
  await page.goto('/panel/clientes');
  await page.getByRole('link', { name: /^Customs ·/ }).click();
  await expect(page.getByRole('row')).not.toHaveCount(1);
  await expect(page.getByRole('link', { name: /Lucía M\./ })).toHaveCount(0);
  await page.goto('/panel/clientes?s=all&q=lucia');
  await page.getByRole('link', { name: /Lucía M\./ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lucía M.' })).toBeVisible();
  await expect(page.getByText(/#1045/)).toBeVisible();
  await expect(page.getByText(/primera hora del drop/)).toBeVisible();
});

test('customs: del tablero al encargo; guardar en demo avisa y no guarda', async ({ page }) => {
  await page.goto('/panel/customs');
  for (const col of ['Solicitud', 'Presupuesto enviado', 'Aceptado · señal', 'En producción', 'Entregado']) {
    await expect(page.getByRole('heading', { level: 2, name: col, exact: true })).toBeVisible();
  }
  await page.getByRole('link', { name: /Gira \[Artista\]/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Gira \[Artista\]/ })).toBeVisible();
  await expect(page.getByText('23 h / 27 h')).toBeVisible();
  await page.getByRole('button', { name: /Pasar a «Entregado»/ }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('customs: mover una tarjeta con el teclado; en demo avisa y la tarjeta vuelve a su columna', async ({ page, isMobile }) => {
  test.skip(isMobile, 'en móvil no hay arrastre: se mueve desde la ficha');
  await page.goto('/panel/customs');
  const live = page.locator('#tablero-anuncio');
  const presupuesto = page.locator('section[data-col="1"]');
  await expect(presupuesto.getByRole('link', { name: 'Look de alfombra roja' })).toBeVisible();
  const grab = page.getByRole('button', { name: 'Mover Look de alfombra roja' });
  await expect(grab).toHaveAttribute('aria-describedby', 'tablero-ayuda');
  await grab.focus();
  await page.keyboard.press('Space');
  await expect(live).toContainText('Cogido: «Look de alfombra roja» · Columna: Presupuesto enviado');
  await expect(grab).toHaveAttribute('aria-pressed', 'true');
  // «Perdido» aparece solo como sitio donde soltar: sin los encargos ya perdidos (en demo, «Camisetas de merchandising»).
  await expect(page.locator('section.is-lost')).toBeVisible();
  await expect(page.locator('section.is-lost .pn-tile')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Camisetas de merchandising' })).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(live).toHaveText('Columna: Aceptado · señal');
  await expect(page.locator('section[data-col="2"]')).toHaveClass(/is-target/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.pn-note[role="alert"]')).toHaveText('Modo demo: no se guarda nada.');
  await expect(live).toContainText('Soltado en Aceptado · señal. No se ha movido');
  await expect(presupuesto.getByRole('link', { name: 'Look de alfombra roja' })).toBeVisible();
  await expect(grab).toBeFocused();
  // Escape cancela sin mover.
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(live).toHaveText('Cancelado: «Look de alfombra roja» sigue en Presupuesto enviado.');
  // Soltar en «Perdido» lleva al formulario de mover de la ficha, que pide el motivo.
  await grab.focus();
  for (const k of ['Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter']) await page.keyboard.press(k);
  await expect(page).toHaveURL(/\/panel\/customs\/cu-alfombra\?fase=perdido/);
  await expect(page.getByRole('combobox', { name: 'A la fase' })).toHaveValue('perdido');
  await expect(page.getByRole('textbox', { name: 'Motivo (si se pierde)' })).toBeFocused();
});

test('customs: arrastrar con el ratón a otra columna; en demo la tarjeta vuelve', async ({ page, isMobile }) => {
  test.skip(isMobile, 'en móvil no hay arrastre: se mueve desde la ficha');
  await page.goto('/panel/customs');
  const grab = page.getByRole('button', { name: 'Mover Chaqueta pintada a mano' });
  const to = page.locator('section[data-col="3"]');
  const a = (await grab.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 10, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 8 });
  await expect(to).toHaveClass(/is-target/);
  await page.mouse.up();
  await expect(page.locator('.pn-note[role="alert"]')).toHaveText('Modo demo: no se guarda nada.');
  await expect(page.locator('section[data-col="2"]').getByRole('link', { name: 'Chaqueta pintada a mano' })).toBeVisible();
});

test('customs: presupuesto en A4 con base, IVA, señal y pendiente; se guarda como PDF imprimiendo, en blanco', async ({ page }) => {
  await page.goto('/panel/customs/cu-gira');
  await page.getByRole('link', { name: 'Presupuesto PDF' }).click();
  await expect(page).toHaveURL(/\/panel\/customs\/cu-gira\/presupuesto$/);
  const hoja = page.locator('article.pn-quote');
  await expect(hoja.getByRole('heading', { level: 2, name: 'Gira [Artista] · 4 piezas' })).toBeVisible();
  await expect(hoja.getByText('CU-014', { exact: true })).toBeVisible();
  await expect(hoja.getByRole('img', { name: 'SOAPBRXND' })).toBeVisible();
  const row = (name: string) => hoja.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  await expect(row('Diseño y patronaje')).toContainText('400 €');
  await expect(row('Base imponible')).toContainText('1.198,35 €');
  await expect(row('IVA (21 %)')).toContainText('251,65 €');
  await expect(row('Total IVA incluido')).toContainText('1.450 €');
  await expect(hoja.getByText('Señal al aceptar (50 %)')).toBeVisible();
  await expect(hoja.getByText('Pendiente a la entrega')).toBeVisible();
  await expect(hoja.getByText('NIF: [PENDIENTE]')).toBeVisible();
  await expect(hoja.getByText(/Los customs no admiten desistimiento/)).toBeVisible();
  await expect(hoja.getByText(/tarjeta, Link o PayPal/)).toBeVisible();
  await expect(hoja.getByText(/TODO-MATERIAL/)).toBeVisible();
  await expect(hoja).not.toContainText(/bizum/i);
  await expect(page.getByRole('button', { name: 'Guardar como PDF' })).toBeVisible();
  // Al imprimir: sin menú ni botones, y papel blanco.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Guardar como PDF' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Panel' })).toBeHidden();
  expect(await hoja.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
});

test('customs: sin precio no hay presupuesto (y no se ofrece imprimir)', async ({ page }) => {
  await page.goto('/panel/customs/cu-boda/presupuesto');
  await expect(page.getByRole('heading', { level: 1, name: 'Sin precio no hay presupuesto' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar como PDF' })).toHaveCount(0);
  await expect(page.locator('article.pn-quote')).toHaveCount(0);
});

test('customs: enlace de pago de la señal; en demo no llama a Stripe, el vigente se copia y se puede desactivar', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/panel/customs/cu-alfombra');
  const cobro = page.locator('section[aria-labelledby="cobro"]');
  await expect(cobro.getByRole('heading', { level: 2, name: 'Cobro por enlace' })).toBeVisible();
  await expect(cobro.getByText(/Toca cobrar: Señal · 1\.200 €/)).toBeVisible();
  await expect(cobro).toContainText('No se manda ningún correo');
  await expect(cobro).not.toContainText(/bizum/i);
  const item = cobro.getByRole('listitem');
  await expect(item).toContainText('Vigente');
  await expect(item).toContainText('por Albert');
  await expect(item.getByRole('textbox', { name: 'Enlace' })).toHaveValue('https://buy.stripe.com/test_EJEMPLO');
  await item.getByRole('button', { name: 'Copiar enlace' }).click();
  await expect(item.getByText('Copiado.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://buy.stripe.com/test_EJEMPLO');
  await page.getByRole('button', { name: 'Enviar enlace de pago' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await page.locator('section[aria-labelledby="cobro"]').getByRole('button', { name: 'Desactivar' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('customs: con la señal cobrada toca el pendiente; sin precio no hay enlace', async ({ page }) => {
  await page.goto('/panel/customs/cu-gira');
  await expect(page.locator('section[aria-labelledby="cobro"]').getByText(/Toca cobrar: Pago final · 725 €/)).toBeVisible();
  await page.goto('/panel/customs/cu-boda');
  await expect(page.getByText('Sin precio no hay enlace de pago.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar enlace de pago' })).toHaveCount(0);
});

test('la tienda sigue con su cabecera y robots no indexa el panel', async ({ page, request }) => {
  await page.goto('/customs');
  await expect(page.locator('.x-top')).toBeVisible();
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /panel');
});

test('móvil: el título de Inicio se ve sin hacer scroll y el menú se abre con su botón', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo en móvil');
  await page.goto('/panel');
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  const menu = page.getByRole('button', { name: 'Menú' });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: /^Clientes/ })).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  // Ya están todas las secciones: ni «Pronto: …» ni «(pronto)»; Ajustes, a la vista del dueño.
  await expect(page.getByText(/^Pronto:/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ajustes' })).toBeVisible();
  await page.getByRole('link', { name: /^Clientes/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Clientes' })).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('escritorio: menú lateral siempre a la vista, sin botón', async ({ page, isMobile }) => {
  test.skip(isMobile, 'solo en escritorio');
  await page.goto('/panel');
  await expect(page.getByRole('button', { name: 'Menú' })).toBeHidden();
  await expect(page.getByRole('link', { name: /^Clientes/ })).toBeVisible();
});

test('«Saltar al contenido» es lo primero y lleva al contenido', async ({ page, isMobile }) => {
  test.skip(isMobile, 'teclado');
  await page.goto('/panel/clientes');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Saltar al contenido' });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page.locator('#contenido')).toBeFocused();
});

test('el panel no se indexa y lleva su CSP con nonce (también en demo), sin romper Next', async ({ page }) => {
  const refused: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) refused.push(m.text()); });
  const res = await page.goto('/panel/customs/cu-gira');
  const h = res!.headers();
  expect(h['x-robots-tag']).toContain('noindex');
  expect(h['cache-control']).toContain('no-store');
  expect(h['content-security-policy']).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  expect(await page.locator('script[nonce]').count()).toBeGreaterThan(0);
  // Una acción de servidor (POST) sigue funcionando bajo la CSP.
  await page.getByRole('button', { name: /Pasar a «Entregado»/ }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  expect(refused).toEqual([]);
});

test('la tienda no lleva la CSP del panel', async ({ request }) => {
  const res = await request.get('/customs');
  expect(res.headers()['content-security-policy']).toBeUndefined();
  expect(res.headers()['x-robots-tag']).toBeUndefined();
});

test('pedidos: pestañas con conteo, búsqueda y estado vacío del diseño', async ({ page }) => {
  await page.goto('/panel/pedidos');
  await expect(page.getByRole('heading', { level: 1, name: 'Pedidos' })).toBeVisible();
  await expect(page.getByRole('link', { name: '#1042' })).toBeVisible();
  await page.getByRole('link', { name: /^A revisar · 1$/ }).click();
  await expect(page.getByRole('link', { name: '#1042' })).toBeVisible();
  await expect(page.getByRole('link', { name: '#1045' })).toHaveCount(0);
  await page.goto('/panel/pedidos?estado=todos&q=lucia');
  await expect(page.getByRole('link', { name: '#1045' })).toBeVisible();
  await expect(page.getByRole('link', { name: '#1044' })).toHaveCount(0);
  await page.goto('/panel/pedidos?estado=sin-pagar');
  await expect(page.getByText('Nada por aquí')).toBeVisible();
  await expect(page.getByText('Disfruta el silencio antes del próximo drop.')).toBeVisible();
});

test('pedido #1042: cobrado sin stock, reembolso con confirmación (sin JS) y en demo no se guarda', async ({ page }) => {
  await page.goto('/panel/pedidos/1042');
  await expect(page.getByRole('heading', { level: 1, name: /Pedido #1042/ })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Cobrado sin stock.' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Cobrado sin stock.' })).toContainText('solo si tienes otra pieza');
  // Sin foto real: el hueco (borde discontinuo, sin texto, marcado TODO-MATERIAL).
  await expect(page.locator('.pn-thumb.is-empty[data-todo="TODO-MATERIAL"]').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Ver ficha/ })).toHaveAttribute('href', '/panel/clientes/c-iker');
  await expect(page.getByRole('link', { name: 'Escribir al cliente' })).toHaveAttribute('href', /^mailto:iker\.s%40correo\.es\?subject=/);
  await page.getByRole('link', { name: 'Reembolsar 78 €' }).click();
  const dialog = page.getByRole('region', { name: 'Confirmar reembolso' });
  await expect(dialog).toContainText('Se devolverán 78,00 €');
  await expect(dialog).toContainText('No se puede deshacer.');
  await dialog.getByRole('button', { name: 'Confirmar reembolso' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Confirmar reembolso' })).toHaveCount(0);
});

test('pedidos: marcar como enviados en demo avisa; las etiquetas salen de la selección', async ({ page }) => {
  await page.goto('/panel/pedidos');
  await page.getByRole('checkbox', { name: 'Seleccionar pedido #1043' }).check();
  await page.getByRole('button', { name: 'Marcar como enviados' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Seleccionar pedido #1042' }).check();
  await page.getByRole('button', { name: 'Imprimir etiquetas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Etiquetas de envío' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Etiquetas' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('08001 Barcelona · Península')).toBeVisible();
});

test('exportar CSV: UTF-8 con BOM, punto y coma, sin caché', async ({ request }) => {
  const res = await request.get('/panel/pedidos/exportar?estado=todos');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['content-disposition']).toMatch(/attachment; filename="pedidos-\d{4}-\d{2}-\d{2}\.csv"/);
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = await res.body();
  expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = body.toString('utf8').slice(1);
  expect(text.split('\r\n')[0]).toMatch(/^Nº;Fecha;Estado;Nombre;Email/);
  expect(text).toContain('1042;');
  // Con pedidos marcados, solo esos.
  const sel = (await (await request.get('/panel/pedidos/exportar?estado=todos&ids=o-1042')).body()).toString('utf8').slice(1);
  expect(sel.trim().split('\r\n')).toHaveLength(2);
  expect(sel).toContain('1042;');
});

test('etiquetas sin marcar nada: solo los pedidos por enviar', async ({ page }) => {
  await page.goto('/panel/pedidos/etiquetas?estado=todos');
  const labels = page.getByRole('list', { name: 'Etiquetas' }).getByRole('listitem');
  await expect(labels).toHaveCount(4);
  await expect(labels.filter({ hasText: 'Pedido #1039' })).toHaveCount(0);
});

test('una dirección que no existe bajo /panel se queda en el panel (404 propio, sin la tienda)', async ({ page }) => {
  for (const path of ['/panel/no-existe', '/panel/pedidos/99999', '/panel/pedidos/abc']) {
    const res = await page.goto(path);
    expect(res!.status(), path).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'No está' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Panel' })).toBeVisible();
    await expect(page.locator('.x-top')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  }
});

test('market: pestañas, colección, vacío con su chiste y ajustar stock en demo avisa', async ({ page }) => {
  await page.goto('/panel/market');
  await expect(page.getByRole('heading', { level: 1, name: 'Market y stock' })).toBeVisible();
  await expect(page.getByText('En el Market', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hoodie Organic Fusion/ })).toBeVisible();
  // Agotadas: el pañuelo (stock 0) está en Archivo y no en el Market.
  await page.getByRole('link', { name: /^Agotadas/ }).click();
  await expect(page.getByRole('link', { name: /Pañuelo Organic Fusion/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hoodie Organic Fusion/ })).toHaveCount(0);
  // Borradores de la colección 01: ninguno.
  await page.goto('/panel/market?estado=draft&coleccion=d-organic-fusion');
  await expect(page.getByText('Ni un borrador')).toBeVisible();
  await expect(page.getByText('O eres muy eficiente o no has diseñado nada. Sospechamos lo segundo.')).toBeVisible();
  await page.goto('/panel/market');
  await page.getByRole('link', { name: 'Ajustar stock' }).click();
  const form = page.getByRole('region', { name: 'Ajustar stock' });
  await form.getByLabel('Talla').selectOption({ label: 'Hoodie Organic Fusion · M · stock 1 · disponible 1' });
  await form.getByLabel('Cantidad').fill('2');
  await form.getByLabel('Motivo').fill('Recuento de inventario');
  await form.getByRole('button', { name: 'Ajustar stock' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('pieza: ficha, tallas con reservas, margen y la tarjeta del Market con «Foto pendiente»', async ({ page }) => {
  await page.goto('/panel/market/hoodie-organic-fusion');
  await expect(page.getByRole('heading', { level: 1, name: 'Hoodie Organic Fusion' })).toBeVisible();
  await expect(page.getByText('Última unidad en M')).toBeVisible();
  await expect(page.getByRole('row', { name: /OF-HOO-L/ })).toBeVisible();
  await expect(page.getByText(/sobre el precio sin IVA · precios con IVA incluido/)).toBeVisible();
  const preview = page.getByRole('region', { name: 'Así sale en el Market' });
  await expect(preview.getByRole('img', { name: 'Foto pendiente: Hoodie Organic Fusion' })).toBeVisible();
  await expect(page.getByLabel('Descripción · búrlate del trabajo, nunca del cliente')).toBeVisible();
  // El diseño no dice de qué arte es (TODO-MATERIAL): hay que elegirlo para guardar.
  await page.getByLabel('Arte').selectOption({ index: 1 });
  // Está arriba y, para el móvil, también al final de la ficha.
  await expect(page.getByRole('button', { name: 'Publicar cambios' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Publicar cambios' }).last().click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('nueva pieza: ficha vacía y guardar el borrador en demo avisa', async ({ page }) => {
  await page.goto('/panel/market/nueva');
  await expect(page.getByRole('heading', { level: 1, name: 'Nueva pieza' })).toBeVisible();
  await page.getByLabel('Nombre').fill('Pieza de prueba');
  for (const campo of ['Colección', 'Tipo de prenda (soporte)', 'Arte', 'Tirada']) await page.getByLabel(campo).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Guardar borrador' }).first().click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('inicio: ventas del diseño, periodo por enlace, margen medio real y el próximo drop en lo urgente', async ({ page }) => {
  await page.goto('/panel');
  const kpis = page.getByRole('region', { name: 'Resumen' });
  await expect(kpis.getByText('312 €')).toBeVisible();
  await expect(kpis.getByText('3 pedidos · ticket medio 104 €')).toBeVisible();
  await expect(kpis.getByText('▲ 18 % frente a noviembre')).toBeVisible();
  await expect(kpis.getByText('Pendiente de Finanzas')).toHaveCount(0);
  await expect(kpis.getByText('58 %')).toBeVisible();
  await expect(kpis.getByRole('link', { name: 'tras materiales, taller y comisiones' })).toHaveAttribute('href', '/panel/finanzas');
  const ventas = page.getByRole('region', { name: 'Ventas' });
  await expect(ventas.getByRole('img', { name: /Ventas por día, últimos 30 días: 4\.870 €/ })).toBeVisible();
  await expect(ventas.getByText('Customs cobrados')).toBeVisible();
  await ventas.getByRole('link', { name: '12 meses' }).click();
  await expect(page).toHaveURL(/ventas=12m/);
  await expect(page.getByRole('region', { name: 'Ventas' }).getByRole('link', { name: '12 meses' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('region', { name: 'Ventas' }).getByRole('img', { name: /por mes, últimos 12 meses/ })).toBeVisible();
  const urgente = page.getByRole('region', { name: /Lo urgente/ });
  await expect(urgente.getByRole('link', { name: 'Sweet Temptation abre el 20 dic' })).toHaveAttribute('href', '/panel/colecciones/sweet-temptation#aviso');
  await expect(urgente.getByText('214 personas en lista de espera. Aviso sin programar.')).toBeVisible();
});

test('colecciones: el próximo drop con su línea de fases; la ficha genera llaves y guarda el aviso sin enviar (demo)', async ({ page }) => {
  await page.goto('/panel/colecciones');
  await expect(page.getByRole('heading', { level: 1, name: 'Colecciones y drops' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Fases del drop' }).first().locator('[aria-current="step"]')).toContainText('Con llave');
  await expect(page.getByRole('link', { name: 'Vista previa' }).first()).toHaveAttribute('href', '/drops/sweet-temptation');
  await page.getByRole('link', { name: /Editar fechas/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sweet Temptation' })).toBeVisible();
  await expect(page.getByRole('row', { name: /ST-TIKTOK/ })).toContainText('9 / 25');
  // Generar lote: en demo no hay llaves de verdad.
  const llaves = page.getByRole('region', { name: 'Llaves de acceso anticipado' });
  await llaves.getByRole('textbox', { name: 'Lote' }).fill('ST-PRUEBA');
  await llaves.getByRole('textbox', { name: 'Canal' }).fill('En mano');
  await llaves.getByRole('button', { name: 'Generar lote' }).click();
  await expect(llaves.getByText(/Modo demo: no se guarda nada\. Aquí no se generan llaves\./)).toBeVisible();
  await expect(llaves.getByText('Solo se ven ahora.')).toHaveCount(0);
  // Aviso: el envío real no está activo; «Programar» guarda el borrador (en demo avisa).
  const aviso = page.getByRole('region', { name: 'Aviso a la lista de espera' });
  await expect(aviso.getByText(/El envío real no está activo/)).toBeVisible();
  await expect(aviso.getByRole('figure', { name: 'Vista previa del correo' })).toContainText('Abrimos Sweet Temptation. Lo sentimos.');
  await expect(aviso.getByRole('figure', { name: 'Vista previa del correo' })).toContainText('Darme de baja de este aviso');
  await expect(aviso.getByRole('figure', { name: 'Vista previa del correo' })).not.toContainText('responde «baja»');
  await aviso.getByRole('button', { name: /Programar/ }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('colecciones: revocar pide confirmación y quitar a alguien de la lista de espera (demo: no guarda)', async ({ page }) => {
  await page.goto('/panel/colecciones/sweet-temptation');
  const fila = page.getByRole('row', { name: /ST-TIKTOK/ });
  await expect(fila.getByRole('checkbox', { name: /Sí, revocar/ })).not.toBeChecked();
  const quitar = page.getByRole('region', { name: 'Quitar de la lista de espera' });
  await quitar.getByLabel('Email').fill('alguien@example.com');
  await quitar.getByRole('checkbox', { name: 'Sí, quitarlo de esta lista' }).check();
  await quitar.getByRole('button', { name: 'Quitar de la lista' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  // En demo no hay lista de verdad: no se ofrece exportar.
  await expect(page.getByRole('region', { name: 'Exportar lista de espera' }).getByText(/no hay lista de espera de verdad/)).toBeVisible();
});

test('colecciones: nueva colección y exportar la lista de espera (CSV a prueba de Excel, sin caché)', async ({ page, request }) => {
  await page.goto('/panel/colecciones/nueva');
  await expect(page.getByRole('heading', { level: 1, name: 'Nueva colección' })).toBeVisible();
  await expect(page.getByLabel(/^Borrador/)).toBeChecked();
  await page.getByLabel('Nombre').fill('Prueba');
  await page.getByLabel('Número').fill('09');
  await page.getByRole('button', { name: 'Crear colección' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  const res = await request.get('/panel/colecciones/sweet-temptation/lista-de-espera');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = await res.body();
  expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect((await request.get('/panel/colecciones/no-existe/lista-de-espera')).status()).toBe(404);
  // Un enlace desde otra web no dispara la exportación.
  expect((await request.get('/panel/colecciones/sweet-temptation/lista-de-espera', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status()).toBe(403);
  expect((await page.goto('/panel/colecciones/no-existe'))!.status()).toBe(404);
});

test('taller: carga de la semana, columnas del canvas y «Pasar a…» sin arrastre (demo: no guarda)', async ({ page }) => {
  await page.goto('/panel/taller');
  await expect(page.getByRole('heading', { level: 1, name: 'Taller' })).toBeVisible();
  await expect(page.getByText('Sin dramas, o con los justos.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Carga de la semana · 14–19 dic' })).toBeVisible();
  await expect(page.getByRole('img', { name: /miércoles 8 de 7 horas/ })).toBeVisible();
  await expect(page.getByText('Mié · 8 h ▲')).toBeVisible();
  const cols = ['En cola', 'Corte y patronaje', 'Confección', 'Estampado', 'Listo para enviar'];
  const heads = page.getByRole('heading', { level: 2 }).filter({ hasText: new RegExp(`^(${cols.join('|')})$`) });
  await expect(heads).toHaveText(cols);
  const cola = page.getByRole('region', { name: 'En cola' });
  await expect(cola.getByRole('article')).toHaveCount(2);
  await expect(cola.getByText('Urgente')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Estampado' }).getByText('Va justo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pedido #1045' })).toHaveAttribute('href', '/panel/pedidos/1045');
  await page.getByRole('button', { name: /^Pasar a «Corte y patronaje» +\(Pañuelo bordado\)$/ }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('taller en móvil: las columnas van apiladas, una debajo de otra', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo en móvil');
  await page.goto('/panel/taller');
  const a = await page.getByRole('region', { name: 'En cola' }).boundingBox();
  const b = await page.getByRole('region', { name: 'Corte y patronaje' }).boundingBox();
  expect(Math.round(a!.x)).toBe(Math.round(b!.x));
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
  const move = page.getByRole('button', { name: /^Pasar a «Corte y patronaje» +\(Pañuelo bordado\)$/ });
  expect((await move.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const addMaterial = page.locator('summary', { hasText: 'Añadir material' });
  expect((await addMaterial.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('taller: «Pedir lo marcado» solo genera la lista (no envía nada); materiales con su ficha', async ({ page }) => {
  await page.goto('/panel/taller');
  await page.getByRole('link', { name: /Pedir lo marcado/ }).click();
  const list = page.getByRole('figure', { name: 'Lista para copiar o imprimir' });
  await expect(list).toContainText('Algodón orgánico 300 g · negro: al menos 6 m');
  await expect(list).toContainText('[Proveedor]');
  await expect(list).not.toContainText('Etiquetas');
  await expect(page.getByText(/No se envía nada/)).toBeVisible();
  await page.goto('/panel/taller/material/m-tinta');
  await expect(page.getByRole('heading', { level: 1, name: 'Tinta serigrafía · rojo' })).toBeVisible();
  await page.getByLabel('Cantidad (l)').fill('2');
  await page.getByLabel('Motivo').fill('Llegó el pedido');
  await page.getByRole('button', { name: 'Ajustar stock' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('taller: fichar rápido, ficha de la orden y orden nueva desde el pedido', async ({ page }) => {
  await page.goto('/panel/taller/fichar');
  await page.getByRole('button', { name: /^Empezar +\(Pañuelo bordado\)$/ }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await page.goto('/panel/taller/orden/ot-5');
  await expect(page.getByRole('heading', { level: 1, name: 'Camiseta estampada × 2' })).toBeVisible();
  await expect(page.getByText('Nadie ha fichado todavía.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pasar a «Listo para enviar»' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dar por hecha' })).toHaveCount(0);
  await page.goto('/panel/pedidos/1045');
  await page.getByRole('link', { name: 'Pasar a taller' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Nueva orden de trabajo' })).toBeVisible();
  await expect(page.getByLabel('De dónde sale')).toHaveValue('pedido:o-1045');
  await page.getByRole('button', { name: 'Abrir la orden' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('inicio: «Taller esta semana» con las cifras del diseño', async ({ page }) => {
  await page.goto('/panel');
  const card = page.getByRole('region', { name: 'Taller esta semana' });
  await expect(card.getByText('Piezas en cola')).toBeVisible();
  await expect(card.getByText('31 h')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Ver taller' })).toHaveAttribute('href', '/panel/taller');
});

test('finanzas: cifras del diseño, cuenta del mes, cobros sin Bizum, impuestos y margen por colección y canal', async ({ page }) => {
  await page.goto('/panel/finanzas');
  await expect(page.getByRole('heading', { level: 1, name: 'Finanzas' })).toBeVisible();
  // Activa en el menú (en móvil, dentro del menú plegado).
  await expect(page.locator('nav[aria-label="Panel"] a[href="/panel/finanzas"][aria-current="page"]')).toHaveCount(1);
  const kpis = page.getByRole('region', { name: 'Resumen' });
  for (const t of ['4.870 €', '2.046 €', '2.824 €', '58 %', 'Objetivo: 55 %', '▲ 18 % frente a noviembre']) await expect(kpis.getByText(t, { exact: true })).toBeVisible();
  const cuenta = page.getByRole('region', { name: 'Cuenta del mes' });
  await expect(cuenta.getByRole('rowheader', { name: 'Horas de taller · 64 h × 12 €' })).toBeVisible();
  await expect(cuenta.getByRole('row', { name: /Resultado 2\.824 € 58 %/ })).toBeVisible();
  await expect(cuenta.getByText(/Comisiones estimadas/)).toBeVisible();
  const cobros = page.getByRole('region', { name: 'Cobros por método' });
  for (const t of ['Tarjeta', 'PayPal', 'Link']) await expect(cobros.getByText(t, { exact: true })).toBeVisible();
  // Bizum no sale en ningún sitio de la pantalla (ni sola ni dentro de una nota), en el mes ni en el trimestre.
  await expect(page.getByText(/bizum/i)).toHaveCount(0);
  expect(await page.content()).not.toMatch(/bizum/i);
  await expect(page.getByText('1.510 €')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Aparta para impuestos' }).getByText(/la cifra final la da tu gestoría/)).toBeVisible();
  const origen = page.getByRole('region', { name: 'Margen por colección y por canal' });
  const of = origen.getByRole('row').filter({ hasText: 'Organic Fusion' });
  for (const t of ['1.980 €', '−760 €', '1.220 €', '62 %']) await expect(of).toContainText(t);
  const cu = origen.getByRole('row').filter({ hasText: /^Customs/ });
  for (const t of ['1.600 €', '−726 €', '874 €', '55 %']) await expect(cu).toContainText(t);
  await page.goto('/panel/finanzas?periodo=trimestre&ref=2026-12');
  await expect(page.getByRole('heading', { level: 1, name: 'Finanzas' })).toBeVisible();
  await expect(page.getByText(/bizum/i)).toHaveCount(0);
  expect(await page.content()).not.toMatch(/bizum/i);
});

test('finanzas: el periodo va por enlace (sin JS); un mes sin datos sale vacío', async ({ page }) => {
  await page.goto('/panel/finanzas');
  const periodo = page.getByRole('navigation', { name: 'Periodo', exact: true });
  await expect(periodo.getByRole('link', { name: 'Diciembre' })).toHaveAttribute('aria-current', 'true');
  await periodo.getByRole('link', { name: '4.º trimestre' }).click();
  await expect(page).toHaveURL(/periodo=trimestre/);
  await expect(page.getByRole('heading', { name: 'Cuenta del trimestre' })).toBeVisible();
  await expect(page.getByText('Sin ingresos en 3.er trimestre')).toBeVisible();
  await page.goto('/panel/finanzas');
  await page.getByRole('navigation', { name: 'Cambiar de periodo' }).getByRole('link', { name: '‹ Noviembre' }).click();
  await expect(page).toHaveURL(/ref=2026-11/);
  await expect(page.getByText(/Ni una venta ni un gasto en Noviembre 2026/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Cambiar de periodo' }).getByRole('link', { name: 'Diciembre ›' })).toBeVisible();
});

test('finanzas: «+ Gasto» lleva al formulario y en demo no se guarda nada', async ({ page }) => {
  await page.goto('/panel/finanzas');
  await page.getByRole('link', { name: '+ Gasto' }).click();
  await expect(page).toHaveURL(/\/panel\/finanzas\/gastos\?periodo=mes&ref=2026-12#gasto/);
  const form = page.getByRole('region', { name: 'Nuevo gasto' });
  await expect(page.getByText('Ni un gasto')).toBeVisible();
  await form.getByLabel('Concepto').fill('Alquiler del estudio');
  await form.getByLabel('Categoría').selectOption('estudio');
  await form.getByLabel('Importe con IVA (€)').fill('242');
  await form.getByLabel(/Fijo mensual/).check();
  await form.getByRole('button', { name: 'Apuntar gasto' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByText('Ni un gasto')).toBeVisible();
});

test('finanzas: exportar para la gestoría (CSV con base, IVA y total, a prueba de Excel, sin caché)', async ({ request }) => {
  const res = await request.get('/panel/finanzas/exportar?periodo=mes&ref=2026-12');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['content-disposition']).toBe('attachment; filename="gestoria-2026-12.csv"');
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = await res.body();
  expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const lines = body.toString('utf8').slice(1).trim().split('\r\n');
  expect(lines[0]).toBe('Tipo;Fecha;Referencia;Concepto;Categoría;Proveedor;Fijo mensual;Base (€);IVA (€);Total (€);Reembolsado (€)');
  expect(lines.some((l) => l.startsWith('Ingreso;15/12/2026;Pedido #1045;Venta de la tienda;Tienda;;;102,48;21,52;124,00;0,00'))).toBe(true);
  expect(lines.at(-1)).toMatch(/^Total gastos;/);
  expect(body.toString('utf8')).not.toMatch(/@|Lucía/);
  const q = await request.get('/panel/finanzas/exportar?periodo=trimestre&ref=2026-11');
  expect(q.headers()['content-disposition']).toBe('attachment; filename="gestoria-2026-T4.csv"');
});

test('finanzas en móvil: nada se sale de la pantalla', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo en móvil');
  for (const path of ['/panel/finanzas', '/panel/finanzas/gastos']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('contenido web: secciones con su estado, legales sin editar y escrituras de la demo que avisan', async ({ page }) => {
  await page.goto('/panel/contenido');
  await expect(page.getByRole('heading', { level: 1, name: 'Contenido web' })).toBeVisible();
  await expect(page.getByText('Cambia textos sin tocar código. Los legales van aparte y sin bromas.')).toBeVisible();
  const secciones = page.getByRole('navigation', { name: 'Secciones de la web' });
  for (const s of ['Portada', 'Colecciones', 'Biografía', 'Diseño gráfico', 'Archivo', 'Customs', 'Botones y errores', 'Legales']) {
    await expect(secciones.getByRole('link', { name: new RegExp(`^${s}`) })).toBeVisible();
  }
  await expect(page.getByText('Publicado', { exact: true })).toBeVisible();
  // El neón no se edita: no hay caja para él.
  await expect(page.getByText('Es un SVG: cambiarlo pide un neón nuevo.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Eslogan/ })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: /Texto de entrada/ })).toHaveValue(/Sin reposición, sin ganas/);
  await expect(page.getByRole('textbox', { name: /Botón principal/ })).toHaveValue('Ver lo que queda');

  await secciones.getByRole('link', { name: /^Botones y errores/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Botones, errores y vacíos' })).toBeVisible();
  await expect(page.getByText('Pago: siempre claro y sin bromas', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Error de pago' })).toHaveAttribute('required', '');
  await page.getByRole('textbox', { name: /Bolsa vacía/ }).fill('Nada por aquí.');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await page.getByRole('button', { name: 'Publicar cambios' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Bolsa vacía/ })).toHaveValue('Todavía no hay nada dentro.');

  await page.goto('/panel/contenido?seccion=legal');
  await expect(page.getByText('Sin bromas', { exact: true })).toBeVisible();
  await expect(page.getByText(/Sin bromas · revisado fuera del panel/)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Publicar cambios' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Condiciones de venta/ })).toHaveAttribute('href', '/legal/condiciones');
});

test('contenido web: «Publicar cambios» es del formulario de los textos y envía lo escrito para guardarlo y publicar (demo: avisa)', async ({ page, browser }) => {
  await page.goto('/panel/contenido?seccion=micro');
  const publicar = page.getByRole('button', { name: 'Publicar cambios' });
  await expect(publicar).toHaveAttribute('form', 'textos');
  expect(await publicar.evaluate((b) => (b as HTMLButtonElement).form?.id)).toBe('textos');
  await page.getByRole('textbox', { name: /Bolsa vacía/ }).fill('Nada por aquí.');
  // Lo que se envía al pulsarlo: lo escrito, lo que había en la caja y que hay que publicar.
  const sent = await page.evaluate(() => {
    const b = document.querySelector<HTMLButtonElement>('button[value="publicar"]')!;
    const f = new FormData(b.form!, b);
    return [f.get('accion'), f.get('seccion'), f.get('micro.bolsa-vacia'), f.get('antes:micro.bolsa-vacia')];
  });
  expect(sent).toEqual(['publicar', 'micro', 'Nada por aquí.', 'Todavía no hay nada dentro.']);
  await publicar.click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Botones, errores y vacíos' })).toBeVisible();

  // Sin JavaScript (el panel funciona con formularios normales), lo mismo.
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: 'http://localhost:3100' });
  const plain = await ctx.newPage();
  await plain.goto('/panel/contenido?seccion=micro');
  await plain.getByRole('textbox', { name: /Bolsa vacía/ }).fill('Nada por aquí.');
  await plain.getByRole('button', { name: 'Publicar cambios' }).click();
  await expect(plain.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(plain).toHaveURL(/seccion=micro/);
  await ctx.close();
});

test('contenido web: historial vacío en la demo y vista previa con los textos de la tienda', async ({ page }) => {
  await page.goto('/panel/contenido?seccion=micro');
  await page.getByRole('link', { name: 'Historial de cambios' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Historial de cambios' })).toBeVisible();
  await expect(page.getByText('Ni un cambio')).toBeVisible();
  await page.goto('/panel/contenido?seccion=micro');
  await page.getByRole('link', { name: 'Vista previa' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vista previa' })).toBeVisible();
  await expect(page.getByText('Todavía no hay nada dentro.')).toBeVisible();
  await expect(page.getByText('No hemos podido empezar el pago. Inténtalo de nuevo en un momento.')).toBeVisible();
  const robots = await page.locator('meta[name="robots"]').getAttribute('content');
  expect(robots).toContain('noindex');
});

test('la tienda sigue mostrando sus textos de siempre en la demo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Ver lo que queda' })).toBeVisible();
  await expect(page.getByText('Piezas únicas o de pocas unidades. Sin reposición, sin ganas. Cuando se acaban, se archivan.')).toBeVisible();
  await page.goto('/bolsa');
  await expect(page.getByText('Todavía no hay nada dentro.')).toBeVisible();
  await page.goto('/customs');
  await expect(page.getByText(/^Prendas a medida, piezas para eventos/)).toBeVisible();
  await page.goto('/biografia');
  await expect(page.getByText(/^SOAPBRXND es una marca de ropa hecha a mano/)).toBeVisible();
  await expect(page.getByText(/^\[BIOGRAFÍA PENDIENTE/)).toBeVisible();
  await page.goto('/grafico');
  await expect(page.getByText('Logos, lettering, carteles, vídeos y publicidad. Hechos cobrando poco y durmiendo menos.')).toBeVisible();
  await page.goto('/archivo');
  await expect(page.getByText(/^Todo lo que hice, lo que vendí/)).toBeVisible();
  await page.goto('/colecciones/sweet-temptation');
  await expect(page.getByText(/^Chaqueta rosa con capucha/)).toBeVisible();
  const r = await page.goto('/no-existe-esta-pagina');
  expect(r?.status()).toBe(404);
  await expect(page.getByText('Esa página no existe o su drop todavía no se ha anunciado.')).toBeVisible();
});

test('ajustes: equipo, qué ve cada rol (desde roles.ts), cobros sin Bizum y envíos del canvas', async ({ page, isMobile }) => {
  await page.goto('/panel/ajustes');
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes y equipo' })).toBeVisible();
  await expect(page.getByText('Control · solo dueño')).toBeVisible();
  await expect(page.getByText('Quién entra, qué puede tocar y cómo se cobra y se envía.')).toBeVisible();
  // El menú ya no dice «pronto» y lleva aquí.
  if (isMobile) await page.getByRole('button', { name: 'Menú' }).click();
  await expect(page.getByRole('navigation', { name: 'Panel' }).getByRole('link', { name: 'Ajustes' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('(pronto)')).toHaveCount(0);

  const equipo = page.getByRole('table').first();
  await expect(equipo.getByRole('rowheader', { name: /Albert/ })).toBeVisible();
  await expect(equipo.getByRole('row', { name: /Albert/ })).toContainText('Dueño');
  await expect(equipo.getByRole('row', { name: /Albert/ })).toContainText('Activo');
  await expect(equipo.getByRole('row', { name: /Taller/ })).toContainText('Pendiente');
  await expect(equipo.getByText('[Persona]')).toHaveCount(2);

  // Tienda y taller no ven Ajustes ni Finanzas; Tienda no ve el Taller (spec, aunque el canvas diga «Ver»).
  const roles = page.locator('table').nth(1);
  const cells = async (row: string) => (await roles.getByRole('row', { name: new RegExp(`^${row}`) }).getByRole('cell').allTextContents()).map((t) => t.trim());
  expect(await cells('Finanzas y ajustes')).toEqual(['Sí', '—', '—']);
  expect(await cells('Taller')).toEqual(['Sí', '—', 'Sí']);
  expect(await cells('Pedidos, Market, drops')).toEqual(['Sí', 'Sí', 'Ver']);
  expect(await cells('Reembolsos')).toEqual(['Sí', 'Pedir', '—']);
  expect(await cells('Clientes y customs')).toEqual(['Sí', 'Sí', '—']);

  // Cobros: sin clave en las pruebas, «Sin configurar»; métodos del checkout y nunca Bizum.
  await expect(page.getByText('Sin configurar')).toBeVisible();
  await expect(page.getByText('Tarjeta y Link')).toBeVisible();
  await expect(page.getByText('PayPal', { exact: true })).toBeVisible();
  await expect(page.getByText(/bizum/i)).toHaveCount(0);
  expect(await page.content()).not.toMatch(/bizum/i);
  await expect(page.getByText('Las claves viven en Vercel, nunca aquí. Pasar a modo real lo hace el dueño.')).toBeVisible();

  // Envíos y taller con los importes de siempre.
  await expect(page.getByRole('textbox', { name: 'Península' })).toHaveValue('4,90 €');
  await expect(page.getByRole('textbox', { name: 'Gratis desde' })).toHaveValue('100 €');
  await expect(page.getByRole('textbox', { name: 'Baleares' })).toHaveValue('7,90 €');
  await expect(page.getByRole('textbox', { name: 'Tarifa de taller' })).toHaveValue('12 €/h');
  await expect(page.getByText('Canarias, Ceuta y Melilla: sin envío por ahora. La tarifa de taller alimenta los márgenes de piezas y customs.')).toBeVisible();

  // Datos de empresa: vacíos en la demo (no se inventan) y nunca en la tienda.
  await expect(page.getByRole('textbox', { name: 'NIF' })).toHaveValue('');
  await expect(page.getByText('TODO-MATERIAL: faltan los datos de empresa.')).toBeVisible();
});

test('ajustes: invitar, cambiar a alguien y guardar avisan en la demo (no se guarda ni se envía nada)', async ({ page }) => {
  await page.goto('/panel/ajustes');
  await page.getByRole('link', { name: 'Invitar' }).click();
  await expect(page.getByRole('heading', { level: 3, name: 'Invitar a alguien' })).toBeVisible();
  await expect(page.getByText(/No se manda ningún correo/)).toContainText('Entra en /panel/acceso con este correo y activa el código de app.');
  await page.getByRole('textbox', { name: 'Correo', exact: true }).fill('nueva@example.com');
  await page.getByRole('textbox', { name: 'Nombre' }).fill('Prueba');
  await page.getByRole('combobox', { name: 'Rol' }).selectOption('taller');
  await page.getByRole('button', { name: 'Crear invitación' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Invitar a alguien' })).toBeVisible();

  await page.goto('/panel/ajustes');
  await page.getByRole('link', { name: 'Cambiar rol o acceso: [Persona], Tienda' }).click();
  await expect(page.getByRole('heading', { level: 3, name: '[Persona] · Tienda' })).toBeVisible();
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();

  // En tu propia fila no hay nada que cambiar.
  await page.goto('/panel/ajustes?persona=p-albert');
  await expect(page.getByText('Es tu fila: tu rol y tu acceso los cambia otro dueño.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Desactivar' })).toHaveCount(0);

  await page.goto('/panel/ajustes');
  await page.getByRole('textbox', { name: 'Península' }).fill('5,50 €');
  await page.getByRole('button', { name: 'Guardar envíos y tarifa' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Península' })).toHaveValue('4,90 €');
  await page.getByRole('button', { name: 'Guardar datos de empresa' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
});

test('ajustes: un importe fuera de límites marca su caja y explica los límites', async ({ page }) => {
  await page.goto('/panel/ajustes?error=settings_range&campo=balearesCents');
  await expect(page.getByRole('alert').first()).toContainText('Fuera de límites');
  await expect(page.getByRole('textbox', { name: 'Baleares' })).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('textbox', { name: 'Península' })).not.toHaveAttribute('aria-invalid', 'true');
});

test('ajustes en móvil: nada se sale de la pantalla', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo en móvil');
  for (const path of ['/panel/ajustes', '/panel/ajustes?invitar=1', '/panel/ajustes?persona=p-tienda']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('la tienda enseña el envío de siempre sin Supabase (bolsa, ficha y legal de envíos)', async ({ page }) => {
  await page.goto('/legal/envios');
  await expect(page.getByText('Península: 48–72 h laborables, 4,90 € (gratis desde 100 €). Baleares: 3–5 días, 7,90 €.')).toBeVisible();
  await page.goto('/p/tee-pompa-repeat');
  await expect(page.getByText(/Envío en 48–72 h a la península por 4,90 €, gratis desde 100 €\./)).toBeVisible();
});

test('clientes: correo a un segmento con vista previa, solo con permiso y sin ningún envío activo', async ({ page }) => {
  await page.goto('/panel/clientes?s=vip');
  await page.getByRole('link', { name: 'Escribir a este segmento' }).click();
  await expect(page).toHaveURL(/\/panel\/clientes\/correo\?segmento=vip$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Escribir a un segmento' })).toBeVisible();
  await expect(page.getByText('3 personas del segmento · 2 con permiso para recibirlo · se excluyen 1 sin permiso')).toBeVisible();
  // Como mucho 5 correos, enmascarados; nunca los correos completos.
  await expect(page.getByRole('list', { name: /enmascarados/ }).getByRole('listitem')).toHaveText(['e•••@marca.example', 'l•••@correo.es']);
  const main = page.locator('main');
  for (const email of ['lucia.m@correo.es', 'eventos@marca.example', 'management@ejemplo.es']) await expect(main).not.toContainText(email);

  // La vista previa sigue lo que se escribe, con el pie legal y la baja.
  await page.getByLabel('Asunto').fill('Vuelve la camiseta en L');
  await page.getByLabel('Cuerpo (texto plano)').fill('Hola.\n\nVuelve el viernes a las 18:00.');
  const preview = page.getByRole('figure', { name: 'Vista previa del correo' });
  await expect(preview).toContainText('Vuelve la camiseta en L');
  await expect(preview).toContainText('Vuelve el viernes a las 18:00.');
  await expect(preview).toContainText('Recibes este correo porque aceptaste recibir comunicaciones de SOAPBRXND.');
  await expect(preview).toContainText('Darme de baja de estos correos');
  await expect(page.getByText('23/78')).toBeVisible();
  await page.getByLabel('Cuerpo (texto plano)').fill('Mira <b>esto</b>');
  await expect(page.getByRole('alert').filter({ hasText: 'Solo texto' })).toBeVisible();

  // Enviar está desactivado y lo dice; ningún botón activo envía.
  const send = page.getByRole('button', { name: 'Enviar', exact: true });
  await expect(send).toBeDisabled();
  await expect(send).toHaveAccessibleDescription('El envío real está desactivado en esta fase: solo vista previa.');
  for (const b of await page.getByRole('button').all()) {
    const name = (await b.textContent())?.trim() ?? '';
    if (/enviar/i.test(name) && await b.isEnabled()) expect(name).toBe('Enviarme una prueba');
  }

  // En demo, «Enviarme una prueba» solo avisa y «Guardar borrador» no guarda.
  await page.getByRole('button', { name: 'Enviarme una prueba' }).click();
  await expect(page.getByText(/Modo demo: no se ha enviado ninguna prueba/)).toBeVisible();
  await page.getByLabel('Asunto').fill('Vuelve la camiseta en L');
  await page.getByLabel('Cuerpo (texto plano)').fill('Hola.');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  await expect(page.getByText('Ningún borrador todavía.', { exact: false })).toBeVisible();
});

test('clientes: correo sin segmento pide elegir uno; un segmento sin nadie con permiso lo dice', async ({ page }) => {
  await page.goto('/panel/clientes/correo');
  await expect(page.getByRole('heading', { level: 2, name: '¿A quién escribes?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar borrador' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Segmentos' }).getByRole('link', { name: 'Dormidos 6 m' }).click();
  await expect(page.getByText('1 persona del segmento · 1 con permiso para recibirlo · se excluyen 0 sin permiso')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeDisabled();
});
