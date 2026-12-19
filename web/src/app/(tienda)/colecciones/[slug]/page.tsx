import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Foto } from '@/components/expediente/Foto';
import { COLECCIONES, coleccion } from '@/data/colecciones';
import { siteTexts } from '@/modules/content/site';

export function generateStaticParams() {
  return COLECCIONES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = coleccion((await params).slug);
  return c ? { title: c.nombre, description: c.resumen, alternates: { canonical: `/colecciones/${c.slug}` } } : {};
}

export default async function Coleccion({ params }: { params: Promise<{ slug: string }> }) {
  const c = coleccion((await params).slug);
  if (!c) notFound();
  const intro = (await siteTexts())[`colecciones.${c.slug}`] ?? c.resumen;
  return (
    <>
      <p className="x-mono"><Link href="/colecciones">01 COLECCIONES</Link> · CARPETA {c.carpeta}</p>
      <h1 className="x-script" style={{ fontSize: 'clamp(64px, 10vw, 140px)', fontWeight: 400, lineHeight: 1 }}>{c.nombre}</h1>
      {intro && <p className="x-lede">{intro}</p>}
      <section className="x-sec" aria-labelledby="piezas">
        <div className="x-head"><h2 id="piezas">Piezas</h2><Link className="x-mono" href="/customs">¿LA QUIERES A TU MEDIDA? →</Link></div>
        <div className="x-grid">
          {c.piezas.map((p, i) => (
            <article key={p.nombre} className="x-card" style={{ animationDelay: `${i * 70}ms` }}>
              <div className="x-card-top x-mono"><span>{c.nombre.toUpperCase()}</span><span>PIEZA {i + 1}</span></div>
              <div className="x-card-pic"><Foto foto={p.foto} sizes="(min-width: 1100px) 25vw, (min-width: 760px) 33vw, 100vw" style={{ objectFit: 'contain' }} /></div>
              <h3>{p.nombre}</h3>
              <p><span className="x-mono" style={{ display: 'block' }}>Motivo de la incidencia</span>{p.insulto}</p>
              {p.trasera && <Foto foto={p.trasera} sizes="(min-width: 760px) 12vw, 45vw" style={{ width: '45%', height: 'auto', aspectRatio: '4 / 5', objectFit: 'contain', background: '#1a1a1a' }} />}
            </article>
          ))}
        </div>
      </section>
      <section className="x-sec" aria-labelledby="looks">
        <div className="x-head"><h2 id="looks">Campaña</h2><span className="x-mono">FOTOS HECHAS CON IA · PRENDAS REALES</span></div>
        <div className="x-looks">{c.looks.map((l) => <Foto key={l.src} foto={l} sizes="(min-width: 1100px) 25vw, (min-width: 520px) 33vw, 100vw" />)}</div>
      </section>
    </>
  );
}
