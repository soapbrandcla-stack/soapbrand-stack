import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Accesibilidad automática (WCAG 2.0/2.1/2.2 A y AA) en las páginas de la fase 1, en modo demo.
// Rompe con violaciones «serious» o «critical»; las «moderate»/«minor» no paran la CI por ahora.
const PAGES = ['/', '/market', '/archivo', '/colecciones', '/colecciones/organic-fusion', '/biografia', '/grafico', '/customs', '/bolsa', '/checkout', '/p/gorro-espuma', '/drops/locked-drop', '/drops/visual-pack-001',
  `/lista-de-espera/confirmar?t=${'a'.repeat(64)}`, `/lista-de-espera/baja?t=9b2f4c1e-0000-4000-8000-000000000001.${'b'.repeat(64)}`, '/legal/cookies'];

for (const path of PAGES) {
  test(`axe: ${path} sin fallos graves de accesibilidad`, async ({ page }) => {
    // Sin animaciones: axe mide el contraste final, no el de una tarjeta a medio aparecer.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const serious = violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect(serious, serious.join('\n')).toEqual([]);
  });
}

test('con prefers-reduced-motion no se mueve nada: neón, franja, tarjetas, sello y lavadora', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const sel of ['.x-neon', '.x-run > div', '.x-card', '.x-door i']) await expect(page.locator(sel).first()).toBeAttached();
  const moving = await page.evaluate(() =>
    ['.x-neon', '.x-run > div', '.x-card', '.x-door i', '.x-stamp']
      .flatMap((sel) => [...document.querySelectorAll(sel)].map((el) => [sel, getComputedStyle(el).animationName] as const))
      .filter(([, name]) => name !== 'none'));
  expect(moving).toEqual([]);
});

test('el foco del teclado se ve (contorno propio de 3 px) en los primeros elementos de la portada', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      return { tag: el.tagName, width: parseFloat(s.outlineWidth), style: s.outlineStyle };
    });
    expect(focus, `Tab ${i + 1}`).not.toBeNull();
    expect(focus, `Tab ${i + 1}: ${JSON.stringify(focus)}`).toMatchObject({ style: 'solid' });
    expect(focus!.width).toBeGreaterThanOrEqual(2);
  }
});
