import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Panel interno en modo demo (sin Supabase): datos de ejemplo del diseño, nada se guarda.
const PAGES = ['/panel', '/panel/clientes', '/panel/clientes/c-lucia', '/panel/customs', '/panel/customs?vista=lista', '/panel/customs/cu-gira', '/panel/customs/nuevo', '/panel/clientes/nuevo'];

for (const path of PAGES) {
  test(`panel ${path}: carga sin la cabecera de la tienda y sin fallos graves de accesibilidad`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Panel' })).toBeVisible();
    await expect(page.locator('.x-top')).toHaveCount(0);
    await expect(page.getByText('MODO DEMO')).toBeVisible();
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
  await expect(page.getByText(/^Pronto:/)).toBeVisible();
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
