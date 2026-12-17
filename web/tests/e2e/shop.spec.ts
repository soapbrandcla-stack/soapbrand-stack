import { expect, test } from '@playwright/test';

test('las artes se agrupan por tipo y enlazan a su página', async ({ page }) => {
  await page.goto('/artes');
  await expect(page.getByRole('heading', { name: 'Patrones de estampado' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Texturas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Textiles' })).toBeVisible();
  await page.getByRole('link', { name: /Ajedrez Lavandería/ }).first().click();
  await expect(page).toHaveURL(/\/artes\/ajedrez-lavanderia$/);
  await expect(page.getByRole('link', { name: /Hoodie Ajedrez Lavandería/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Pañuelo Ajedrez Lavandería/ })).toBeVisible();
});

test('ficha → bolsa con el total calculado en el servidor', async ({ page }) => {
  await page.goto('/p/hoodie-ajedrez-lavanderia');
  await expect(page.getByRole('heading', { name: 'Hoodie Ajedrez Lavandería' })).toBeVisible();
  await expect(page.getByTestId('price')).toHaveText('65 €');
  await expect(page.getByRole('radio', { name: 'XL' })).toBeDisabled();
  await page.getByText('L', { exact: true }).click();
  await expect(page.getByTestId('stock')).toHaveText('SOLO QUEDAN 2');
  await page.getByRole('button', { name: 'Añadir a la bolsa' }).click();
  await expect(page).toHaveURL(/\/bolsa/);
  const line = page.getByTestId('bag-line');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('Hoodie Ajedrez Lavandería');
  await expect(line).toContainText('L');
  await expect(page.getByTestId('bag-total')).toHaveText('65 €');
  await expect(page.getByTestId('bag-count')).toHaveText('1');
});

test('en modo demo el checkout avisa de que el pago no está activo', async ({ page }) => {
  await page.goto('/p/tee-pompa-repeat');
  await page.getByText('M', { exact: true }).click();
  await page.getByRole('button', { name: 'Añadir a la bolsa' }).click();
  await page.getByRole('link', { name: 'Finalizar compra' }).click();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.getByText('El pago no está activo')).toBeVisible();
  await expect(page.getByRole('button', { name: /Pagar/ })).toBeDisabled();
  // El botón no promete solo tarjeta: los métodos de pago se dicen claros.
  await expect(page.getByText('Tarjeta, Link o PayPal')).toBeVisible();
  await expect(page.getByText('1 línea', { exact: true })).toBeVisible();
});

test('un drop abierto lista sus productos; uno anunciado no deja comprar', async ({ page }) => {
  await page.goto('/drops/first-signal');
  await expect(page.getByRole('heading', { name: 'FIRST SIGNAL' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Tee Pompa Repeat/ })).toBeVisible();
  await page.goto('/drops/visual-pack-001');
  await expect(page.getByText('ANUNCIADO')).toBeVisible();
  await page.getByRole('link', { name: /Lámina Sábana Tendida/ }).click();
  await expect(page.getByRole('button', { name: 'Añadir a la bolsa' })).toHaveCount(0);
  await expect(page.getByText(/Se abre el/)).toBeVisible();
});

test('un drop en borrador no existe', async ({ page }) => {
  const res = await page.goto('/drops/next-chapter');
  expect(res?.status()).toBe(404);
});

test('drop con llave: «Tengo llave» sin JS acaba en error controlado en demo; «Avísame» pide consentimiento y no guarda', async ({ page }) => {
  await page.goto('/drops/locked-drop');
  const llave = page.getByRole('region', { name: 'Tengo llave' });
  await llave.getByLabel('Tu llave').fill('ABCDE-FGHJK');
  await llave.getByRole('button', { name: 'Usar llave' }).click();
  await expect(page).toHaveURL(/llave=key_invalid/);
  await expect(page.getByRole('alert').filter({ hasText: 'Esa llave no existe.' })).toContainText('Modo demo');
  const avisame = page.getByRole('region', { name: 'Avísame' });
  await expect(avisame.getByText('Modo demo: no se guarda nada.')).toBeVisible();
  const consent = avisame.getByRole('checkbox', { name: /Quiero que me aviséis/ });
  await expect(consent).not.toBeChecked();
  await expect(avisame.getByRole('link', { name: 'política de privacidad' })).toHaveAttribute('href', '/legal/privacidad');
  await avisame.getByLabel('Email').fill('prueba@example.com');
  await consent.check();
  await avisame.getByRole('button', { name: 'Avísame' }).click();
  await expect(page).toHaveURL(/avisame=demo/);
  await expect(page.getByText('Modo demo: no se ha guardado nada.')).toBeVisible();
  // Sin llave no hay botón de compra en sus piezas.
  await expect(page.getByRole('button', { name: 'Añadir a la bolsa' })).toHaveCount(0);
});

test('lista de espera: abrir el enlace de confirmar o de baja no hace nada solo; el botón sí (en demo no guarda ni borra)', async ({ page }) => {
  await page.goto(`/lista-de-espera/confirmar?t=${'a'.repeat(64)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Confirmar el aviso' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar el aviso' }).click();
  await expect(page).toHaveURL(/estado=demo/);
  await expect(page.getByRole('heading', { level: 1, name: 'Modo demo' })).toBeVisible();
  // Un enlace mal formado no enseña el botón.
  await page.goto('/lista-de-espera/confirmar?t=nope');
  await expect(page.getByRole('heading', { level: 1, name: 'Ese enlace ya no vale' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar el aviso' })).toHaveCount(0);

  await page.goto(`/lista-de-espera/baja?t=9b2f4c1e-0000-4000-8000-000000000001.${'b'.repeat(64)}`);
  await page.getByRole('button', { name: 'Darme de baja' }).click();
  await expect(page).toHaveURL(/estado=demo/);
  await page.goto('/lista-de-espera/baja?t=x');
  await expect(page.getByRole('heading', { level: 1, name: 'Ese enlace no vale' })).toBeVisible();
});

test('baja con un clic (RFC 8058): el POST del cliente de correo responde; un GET solo lleva a la página', async ({ request }) => {
  const t = `9b2f4c1e-0000-4000-8000-000000000001.${'b'.repeat(64)}`;
  const post = await request.post(`/api/lista-de-espera/baja?t=${t}`, { form: { 'List-Unsubscribe': 'One-Click' } });
  expect(post.status()).toBe(200);
  expect(await post.text()).toContain('Modo demo');
  const get = await request.get(`/api/lista-de-espera/baja?t=${t}`, { maxRedirects: 0 });
  expect(get.status()).toBe(303);
  expect(get.headers().location).toContain(`/lista-de-espera/baja?t=${t}`);
});

test('las políticas cuentan las cookies de las llaves y los registros de seguridad', async ({ page }) => {
  await page.goto('/legal/cookies');
  await expect(page.getByText(/sbx_llaves: .*24 horas/)).toBeVisible();
  await expect(page.getByText(/sbx_sesion: .*24 horas/)).toBeVisible();
  await page.goto('/legal/privacidad');
  await expect(page.getByText(/Registros técnicos de seguridad/)).toBeVisible();
  await expect(page.getByText(/6 meses después de que el drop pase al archivo/)).toBeVisible();
});
