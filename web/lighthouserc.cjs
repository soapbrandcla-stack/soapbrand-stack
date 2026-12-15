/*
 * Lighthouse CI: presupuestos de la web en móvil (la configuración por defecto de Lighthouse es móvil).
 * Se ejecuta en CI sobre `pnpm start` en modo demo: `pnpm build && npx @lhci/cli@0.15.1 autorun --config=lighthouserc.cjs`.
 * Rendimiento, accesibilidad, buenas prácticas y SEO ≥ 90 en cada página.
 */
module.exports = {
  ci: {
    collect: {
      startServerCommand: 'pnpm start --port 3300',
      startServerReadyPattern: 'Ready',
      url: [
        'http://localhost:3300/',
        'http://localhost:3300/market',
        'http://localhost:3300/colecciones/organic-fusion',
        'http://localhost:3300/p/gorro-espuma',
        'http://localhost:3300/customs',
      ],
      numberOfRuns: 3,
      settings: { chromeFlags: '--no-sandbox --headless=new' },
    },
    assert: {
      // Mediana de 3 pasadas por página: una sola pasada varía ±5 puntos.
      assertions: {
        'categories:performance': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'categories:accessibility': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'categories:best-practices': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
        'categories:seo': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
      },
    },
    // Informes HTML/JSON en disco (el workflow los sube como artefacto); nada sale a servidores de terceros.
    upload: { target: 'filesystem', outputDir: './lighthouse-report' },
  },
};
