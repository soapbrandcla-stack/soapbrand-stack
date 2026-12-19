import { GRAFICO } from '@/data/expediente';
import { siteTexts } from '@/modules/content/site';

export const metadata = { title: 'Diseño gráfico', description: 'Logos, lettering, carteles y publicidad hechos cobrando poco y durmiendo menos.', alternates: { canonical: '/grafico' } };

export default async function Grafico() {
  const t = await siteTexts();
  return (
    <>
      <p className="x-mono">03 DISEÑO GRÁFICO · EL ORDENADOR DE LA OFICINA</p>
      <h1>Diseño gráfico</h1>
      {t['grafico.intro'] && <p className="x-lede" style={{ marginBottom: 32 }}>{t['grafico.intro']}</p>}
      <div className="x-grid">
        <article className="x-card">
          <div className="x-card-top x-mono"><span>G-001</span><span>IDENTIDAD</span></div>
          <div className="x-card-pic" style={{ background: '#151515' }}><span className="x-emblem" aria-hidden="true" style={{ width: '62%', height: '62%', color: 'var(--ink)' }} /></div>
          <h3>{GRAFICO[0].titulo}</h3><p>{GRAFICO[0].nota}</p>
        </article>
        <article className="x-card">
          <div className="x-card-top x-mono"><span>G-002</span><span>LETTERING</span></div>
          <div className="x-card-pic" style={{ background: '#151515', padding: 18 }}><div className="x-neon" role="img" aria-label="Neón del eslogan"><i /></div></div>
          <h3>{GRAFICO[1].titulo}</h3><p>{GRAFICO[1].nota}</p>
        </article>
        {GRAFICO.slice(2).map((g) => (
          <article key={g.codigo} className="x-card">
            <div className="x-card-top x-mono"><span>{g.codigo}</span><span>{g.tipo.toUpperCase()}</span></div>
            <div className="x-card-pic" style={{ background: '#151515' }}><span className="x-mono">SIN IMAGEN TODAVÍA</span></div>
            <h3>{g.titulo}</h3><p>{g.nota}</p>
          </article>
        ))}
      </div>
    </>
  );
}
