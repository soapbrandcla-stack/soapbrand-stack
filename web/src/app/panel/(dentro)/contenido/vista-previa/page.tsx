/*
 * Vista previa de Contenido web: una maqueta fiel de cada sitio de la tienda
 * con los textos EN BORRADOR (o, si no hay, los publicados), con las mismas
 * clases de la tienda (globals.css). Dentro del panel, así que sin indexar
 * (robots del layout del panel) y sin la cabecera ni el pie de la tienda.
 * Los títulos de la maqueta no son encabezados: la página tiene los suyos.
 */
import Link from 'next/link';
import { ContentCrumb, SectionPills } from '@/components/panel/ContentParts';
import { Flash } from '@/components/panel/Flash';
import { COLECCIONES } from '@/data/colecciones';
import { ESLOGAN } from '@/data/expediente';
import { publishContent } from '@/modules/content/actions';
import { paragraphs, parseSection, sectionView, type ContentSection } from '@/modules/content/domain';
import { contentRows } from '@/modules/content/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Vista previa · Contenido web', robots: { index: false, follow: false } };

function Shot({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <figure className="pn-ct-shot">
      <figcaption className="pn-m">{caption}</figcaption>
      <div className="pn-ct-shop">{children}</div>
    </figure>
  );
}

function Preview({ section, t }: { section: ContentSection; t: Record<string, string> }) {
  switch (section.id) {
    case 'portada':
      return (
        <Shot caption="Portada · /">
          <div className="x-hero-main">
            <p className="x-mono">ASUNTO:</p>
            <div className="x-neon" role="img" aria-label={ESLOGAN}><i /></div>
            <p className="pn-ct-h1">Ropa hecha a mano por alguien que odia hacer ropa.</p>
            {t['portada.entrada'] && <p className="x-lede">{t['portada.entrada']}</p>}
            <div className="pn-ct-ctas"><span className="x-cta">{t['portada.boton']}</span><span className="x-ghost">Pedir un custom</span></div>
          </div>
        </Shot>
      );
    case 'colecciones':
      return (
        <>
          {COLECCIONES.map((c) => (
            <Shot key={c.slug} caption={`Colección · /colecciones/${c.slug}`}>
              <p className="x-mono">01 COLECCIONES · CARPETA {c.carpeta}</p>
              <p className="x-script pn-ct-script">{c.nombre}</p>
              {t[`colecciones.${c.slug}`] && <p className="x-lede">{t[`colecciones.${c.slug}`]}</p>}
            </Shot>
          ))}
        </>
      );
    case 'bio':
      return (
        <Shot caption="Biografía · /biografia">
          <p className="x-mono">02 BIOGRAFÍA · FICHA DEL EMPLEADO</p>
          <p className="pn-ct-h1">Empleado del mes: <span className="x-red">nunca</span>.</p>
          {paragraphs(t['bio.quienes'] ?? '').map((p, i) => <p key={i} className="x-lede">{p}</p>)}
          <div className="pn-ct-ctas"><span className="x-cta">Encárgame algo (si te atreves)</span></div>
        </Shot>
      );
    case 'grafico':
      return (
        <Shot caption="Diseño gráfico · /grafico">
          <p className="x-mono">03 DISEÑO GRÁFICO · EL ORDENADOR DE LA OFICINA</p>
          <p className="pn-ct-h1">Diseño gráfico</p>
          {t['grafico.intro'] && <p className="x-lede">{t['grafico.intro']}</p>}
        </Shot>
      );
    case 'archivo':
      return (
        <Shot caption="Archivo · /archivo">
          <p className="x-mono">04 ARCHIVO · EXPEDIENTES CERRADOS</p>
          <p className="pn-ct-h1">Archivo</p>
          {t['archivo.intro'] && <p className="x-lede">{t['archivo.intro']}</p>}
        </Shot>
      );
    case 'customs':
      return (
        <>
          <Shot caption="Customs · /customs">
            <p className="x-mono">06 CUSTOMS · SOLICITUD DE TRABAJO NO DESEADO</p>
            <p className="pn-ct-h1">¿Quieres algo <span className="x-script x-red pn-ct-script-in">solo tuyo?</span></p>
            {t['customs.llamada'] && <p className="x-lede">{t['customs.llamada']}</p>}
          </Shot>
          <Shot caption="Customs · tras enviar el formulario">
            <p className="x-note">{t['customs.enviado']}</p>
          </Shot>
        </>
      );
    case 'micro':
      return (
        <>
          <Shot caption="Bolsa vacía · /bolsa">
            <p className="pn-ct-h1">Tu bolsa</p>
            <p className="tk-lede">{t['micro.bolsa-vacia']}</p>
            <p><span className="tk-btn">Ver los drops</span></p>
          </Shot>
          <Shot caption="Error 404 · página que no existe">
            <p className="pn-ct-h1">Aquí no hay nada en el tambor</p>
            <p className="tk-lede">{t['micro.404']}</p>
            <p><span className="tk-btn">Ver los drops</span></p>
          </Shot>
          <Shot caption="Error de pago · /checkout, si no se puede empezar el pago">
            <p className="tk-alert">{t['micro.pago']}</p>
          </Shot>
        </>
      );
    case 'legal':
      return (
        <p className="pn-note is-warn" role="note">
          Los legales no tienen vista previa aquí: viven en el código y los revisa la gestoría. Míralos en la web, empezando por las <Link href="/legal/condiciones">condiciones de venta</Link>.
        </p>
      );
  }
}

export default async function VistaPrevia({ searchParams }: { searchParams: Promise<{ seccion?: string; error?: string; aviso?: string }> }) {
  await requireStaff('contenido');
  const sp = await searchParams;
  const section = parseSection(sp.seccion);
  let rows = null;
  try {
    rows = await contentRows();
  } catch (e) {
    console.error('panel: vista previa de contenido', (e as Error).message);
  }
  const v = sectionView(section, rows ?? []);
  const t = Object.fromEntries(v.fields.map((f) => [f.key, f.value]));
  return (
    <>
      <ContentCrumb section={section} here="Vista previa" />
      <header className="pn-head">
        <div>
          <h1>Vista previa</h1>
          <p>{section.legal ? 'Legales: sin bromas y fuera del panel.' : v.drafts
            ? `${section.title} con ${v.drafts === 1 ? 'el borrador' : `los ${v.drafts} borradores`}. No sale en la web hasta publicar.`
            : `${section.title} tal como sale en la web: no hay borradores.`}</p>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href={`/panel/contenido?seccion=${section.id}`}>Volver a editar</Link>
          {!section.legal && rows && v.drafts > 0 && (
            <form action={publishContent}>
              <input type="hidden" name="seccion" value={section.id} />
              <input type="hidden" name="desde" value="vista-previa" />
              <button type="submit" className="pn-btn is-main">Publicar cambios</button>
            </form>
          )}
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <SectionPills current={section} base="/panel/contenido/vista-previa" label="Sección de la vista previa" />
      {!rows
        ? <p className="pn-note is-bad" role="alert">No se han podido cargar los textos. Recarga la página; si sigue, avisa.</p>
        : <div className="pn-ct-preview"><Preview section={section} t={t} /></div>}
    </>
  );
}
