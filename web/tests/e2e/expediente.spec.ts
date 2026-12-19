import { expect, test } from '@playwright/test';

test('la portada es el expediente: neón, parte de horas, market y customs', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('img', { name: /Are you sure you're going to wear this shit/ })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Ninguna pagada');
  await expect(page.getByRole('heading', { name: /05 Market/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^La quiero:/ }).first()).toBeVisible();
  await expect(page.locator('#lavanderia')).toHaveCount(0);
});

test('las pestañas llevan a cada sección', async ({ page }) => {
  for (const [tab, heading] of [['01 Colecciones', 'Colecciones'], ['02 Biografía', /Empleado del mes/], ['03 Diseño gráfico', 'Diseño gráfico'], ['04 Archivo', 'Archivo'], ['05 Market', 'Market'], ['06 Customs', /solo tuyo/]] as const) {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: tab }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('una colección enseña sus piezas con su insulto', async ({ page }) => {
  await page.goto('/colecciones/organic-fusion');
  await expect(page.getByRole('heading', { level: 1, name: 'Organic Fusion' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cazadora de capas' })).toBeVisible();
});

test('customs: sin correo configurado no rompe y da el email', async ({ page }) => {
  await page.goto('/customs');
  await page.getByLabel('Email').fill('ana@ejemplo.com');
  await page.getByLabel('¿Qué quieres que te haga?').fill('Una chaqueta con estrellas para una boda');
  await page.getByRole('button', { name: /Enviar/ }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('@');
});

test('customs: un email mal escrito se avisa', async ({ page }) => {
  await page.goto('/customs?error=email');
  await expect(page.locator('p[role="alert"]')).toContainText('email');
});

// Usa la semilla demo (src/data/seed.ts): hay piezas con stock y una agotada (panuelo-ajedrez-lavanderia, stock 0).
test('el Market de la portada solo enseña piezas disponibles', async ({ page }) => {
  await page.goto('/');
  const market = page.getByRole('region', { name: /05 Market/ });
  await expect(market.getByRole('link', { name: /^La quiero:/ }).first()).toBeVisible();
  await expect(market.getByRole('link', { name: 'Ver en archivo' })).toHaveCount(0);
  await expect(market.getByText('UNIDADES 0', { exact: true })).toHaveCount(0);
});

test('lo vendido de la semilla aparece en el Archivo', async ({ page }) => {
  await page.goto('/archivo');
  await expect(page.getByText('UNIDADES 0', { exact: true }).first()).toBeVisible();
});

test('/market no lista piezas agotadas y cada pieza lleva a su ficha', async ({ page }) => {
  await page.goto('/market');
  await expect(page.getByRole('heading', { level: 1, name: 'Market' })).toBeVisible();
  await expect(page.getByText('UNIDADES 0', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver en archivo' })).toHaveCount(0);
  await page.getByRole('link', { name: /^La quiero:/ }).first().click();
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('SEO: la portada declara la organización y cada sección tiene su URL canónica', async ({ page }) => {
  await page.goto('/');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  const org = ld.map((t) => JSON.parse(t)).find((j) => j['@type'] === 'Organization');
  expect(org).toMatchObject({ name: 'SOAPBRXND', logo: expect.stringContaining('/marca/logotipo.webp') });
  for (const path of ['/', '/market', '/archivo', '/colecciones', '/colecciones/organic-fusion', '/customs', '/lavanderia', '/drops']) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', path === '/' ? /^https?:\/\/[^/]+\/?$/ : new RegExp(`${path}$`));
  }
});

// Decisión del dueño (2026-12-16): en la tienda, fotos reales de la prenda o «Foto pendiente»; el mockup pixel solo vive en la lavandería.
test('las piezas sin foto real enseñan «Foto pendiente», nunca el mockup pixel', async ({ page }) => {
  for (const path of ['/market', '/archivo']) {
    await page.goto(path);
    await expect(page.getByRole('img', { name: /^Foto pendiente: / }).first()).toBeVisible();
    await expect(page.locator('svg[shape-rendering="crispEdges"]')).toHaveCount(0);
  }
  await page.goto('/colecciones/organic-fusion');
  await expect(page.locator('svg[shape-rendering="crispEdges"]')).toHaveCount(0);
  await page.goto('/market');
  await page.getByRole('link', { name: /^La quiero:/ }).first().click();
  // Esperar a la ficha (antes, la comprobación podía pasar todavía en /market). En la ficha, la muestra del arte
  // (ArtSwatch, junto a «El arte de esta pieza es…») sí es pixel a propósito; las fotos de la pieza, nunca.
  await expect(page).toHaveURL(/\/p\//);
  await expect(page.locator('.tk-photos').getByRole('img', { name: /^Foto pendiente: / })).toBeVisible();
  await expect(page.locator('.tk-photos svg[shape-rendering="crispEdges"]')).toHaveCount(0);
});

// Revisión I-4 y M-5: una foto real (next/image con su ancho y alto reales) ocupa la misma caja 4:5 que «Foto pendiente»,
// sea cual sea su proporción; así nada se mueve al cargar. En demo no hay fotos: se cambia el hueco por un <img> como el de next/image.
test('una foto real ocupa la misma caja 4:5 que «Foto pendiente», también si es apaisada', async ({ page }) => {
  const swaps: [string, string][] = [
    ['/market', '.x-card-pic svg'], ['/', '.x-card-pic svg'], ['/archivo', '.x-card-pic svg'],
    ['/p/gorro-espuma', '.tk-photos svg'], ['/drops/first-signal', '.tk-piece-art svg'],
  ];
  for (const [path, selector] of swaps) {
    await page.goto(path);
    for (const [w, h] of [[1920, 2400], [2400, 1600]]) {
      const box = await page.locator(selector).first().evaluate((el, [w, h]) => {
        const before = el.getBoundingClientRect();
        const img = document.createElement('img');
        img.width = w!; img.height = h!; img.alt = '';
        img.setAttribute('class', el.getAttribute('class') ?? '');
        el.replaceWith(img);
        const after = img.getBoundingClientRect();
        img.replaceWith(el);
        return { before: [Math.round(before.width), Math.round(before.height)], after: [Math.round(after.width), Math.round(after.height)] };
      }, [w, h]);
      expect(box.after, `${path} ${selector} ${w}×${h}`).toEqual(box.before);
      expect(Math.abs(box.after[1]! / box.after[0]! - 1.25), `${path} ${selector} 4:5`).toBeLessThan(0.03);
    }
  }
});
