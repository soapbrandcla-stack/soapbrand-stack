/* Piezas de Contenido web (13): menú de secciones con «cuándo se cambió» y cambio de sección en historial y vista previa. */
import Link from 'next/link';
import { CONTENT_SECTIONS, type ContentSection, type SectionId } from '@/modules/content/domain';

/** Lista de secciones (izquierda en escritorio, arriba y apiladas en móvil). */
export function SectionNav({ current, when }: { current: ContentSection; when: Record<SectionId, string> }) {
  return (
    <nav aria-label="Secciones de la web" className="pn-card pn-ct-nav">
      <ul>
        {CONTENT_SECTIONS.map((s) => (
          <li key={s.id}>
            <Link href={`/panel/contenido?seccion=${s.id}`} aria-current={s.id === current.id ? 'page' : undefined}>
              <span>{s.label}</span><span className="pn-m">{when[s.id]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Pastillas para cambiar de sección sin salir de la página (historial, vista previa). */
export function SectionPills({ current, base, label }: { current: ContentSection; base: string; label: string }) {
  return (
    <nav aria-label={label} className="pn-pills pn-ct-pills">
      {CONTENT_SECTIONS.map((s) => (
        <Link key={s.id} className="pn-pill" href={`${base}?seccion=${s.id}`} aria-current={s.id === current.id ? 'true' : undefined}>{s.label}</Link>
      ))}
    </nav>
  );
}

/** Ruta: Contenido web / … */
export function ContentCrumb({ section, here }: { section: ContentSection; here: string }) {
  return (
    <nav aria-label="Ruta" className="pn-m pn-crumb">
      <Link href={`/panel/contenido?seccion=${section.id}`}>Contenido web</Link><span aria-hidden="true">/</span><span>{here}</span>
    </nav>
  );
}
