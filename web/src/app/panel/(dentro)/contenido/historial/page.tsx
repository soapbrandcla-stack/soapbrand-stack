import { ContentCrumb, SectionPills } from '@/components/panel/ContentParts';
import { Flash } from '@/components/panel/Flash';
import { revertContent } from '@/modules/content/actions';
import { ACTION_LABEL, dateTimeShort, fieldOf, parseSection, type HistoryEntry } from '@/modules/content/domain';
import { contentHistory } from '@/modules/content/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Historial de cambios · Contenido web' };

const Text = ({ v }: { v: string | null }) =>
  v === null ? <span className="pn-dim">El texto de siempre (el del código)</span> : v === '' ? <span className="pn-dim">(vacío)</span> : <span className="pn-pre">{v}</span>;

export default async function Historial({ searchParams }: { searchParams: Promise<{ seccion?: string; aviso?: string; error?: string }> }) {
  await requireStaff('contenido');
  const sp = await searchParams;
  const section = parseSection(sp.seccion);
  let list: HistoryEntry[] | null = null;
  try {
    list = await contentHistory(section);
  } catch (e) {
    console.error('panel: historial de contenido', (e as Error).message);
  }
  return (
    <>
      <ContentCrumb section={section} here="Historial de cambios" />
      <header className="pn-head">
        <div>
          <h1>Historial de cambios</h1>
          <p>Quién cambió qué y cuándo. «Volver a esta versión» la deja como borrador: la web no cambia hasta publicar.</p>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <SectionPills current={section} base="/panel/contenido/historial" label="Sección del historial" />
      <section className="pn-card" aria-labelledby="historial-titulo">
        <div className="pn-card-head"><h2 id="historial-titulo">{section.title}</h2><span className="pn-m">{list ? `${list.length} ${list.length === 1 ? 'cambio' : 'cambios'}` : ''}</span></div>
        {section.legal ? (
          <p className="pn-note is-warn" role="note">Sin bromas · revisado fuera del panel. Los cambios de las páginas legales van por el código, con la revisión de la gestoría: no salen aquí.</p>
        ) : !list ? (
          <p className="pn-note is-bad" role="alert">No se ha podido cargar el historial. Recarga la página; si sigue, avisa.</p>
        ) : list.length === 0 ? (
          <div className="pn-empty is-center">
            <span className="pn-pin">Ni un cambio</span>
            <span className="pn-dim">Nadie ha tocado estos textos desde el panel. Lo que sale en la web es el texto de siempre.</span>
          </div>
        ) : (
          <ol className="pn-rows pn-ct-history">
            {list.map((h) => (
              <li key={h.id} className="pn-ct-entry">
                <div className="pn-ct-entry-head">
                  <span className={`pn-chip${h.action === 'content_publish' ? ' is-ok' : ' is-warn'}`}>{ACTION_LABEL[h.action] ?? h.action}</span>
                  <strong>{fieldOf(h.key)?.label ?? h.key}</strong>
                  <span className="pn-dim pn-xsmall"><time dateTime={h.at}>{dateTimeShort(h.at)}</time> · {h.who ?? 'Alguien que ya no está en el equipo'}</span>
                </div>
                <dl className="pn-ct-diff">
                  <div><dt className="pn-m">Antes</dt><dd><Text v={h.before} /></dd></div>
                  <div><dt className="pn-m">Después</dt><dd><Text v={h.after} /></dd></div>
                </dl>
                {h.after !== null && (
                  <form action={revertContent}>
                    <input type="hidden" name="seccion" value={section.id} />
                    <input type="hidden" name="version" value={h.id} />
                    <button type="submit" className="pn-btn is-small pn-ct-revert">Volver a esta versión</button>
                  </form>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
