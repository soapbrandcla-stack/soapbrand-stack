import Link from 'next/link';
import { SectionNav } from '@/components/panel/ContentParts';
import { Flash } from '@/components/panel/Flash';
import { ago } from '@/modules/crm/domain';
import { publishContent, saveContent } from '@/modules/content/actions';
import { parseSection, sectionView, type FieldView, type SectionView } from '@/modules/content/domain';
import { contentRows, sectionWhens } from '@/modules/content/source';
import { requireStaff } from '@/modules/panel/auth';

export const metadata = { title: 'Contenido web' };

const FIELD_ERROR: Record<string, string> = {
  content_html: 'Solo texto: sin etiquetas HTML ni códigos como &amp;.',
  content_too_long: 'Demasiado largo para este sitio.',
  content_required: 'No puede quedar vacío.',
  unknown_content: 'Este texto no se cambia desde aquí.',
};

const idOf = (key: string) => key.replace('.', '-');

function Field({ f, error }: { f: FieldView; error?: string }) {
  const id = idOf(f.key);
  if (f.readOnly) {
    return (
      <div className="pn-field" id={`campo-${id}`}>
        <span className="pn-m" id={`l-${id}`}>{f.label} <span className="pn-chip">Solo lectura</span></span>
        <p className="pn-ct-ro" aria-labelledby={`l-${id}`}>{f.value}</p>
        <span className="pn-dim pn-xsmall">{f.hint}</span>
      </div>
    );
  }
  const msg = error ? (f.key === 'micro.pago' && error === 'content_required'
    ? 'El error de pago no puede quedar vacío: es lo que lee quien no ha podido pagar.' : FIELD_ERROR[error] ?? FIELD_ERROR.unknown_content) : null;
  const described = [`h-${id}`, f.draft ? `d-${id}` : '', msg ? `e-${id}` : ''].filter(Boolean).join(' ');
  return (
    <div className="pn-field pn-ct-field" id={`campo-${id}`}>
      <label className="pn-m" htmlFor={`f-${id}`}>{f.label}{f.required ? '' : ' · opcional'}</label>
      {f.warning && <p className="pn-note is-warn pn-small" role="note">{f.warning}</p>}
      <textarea id={`f-${id}`} name={f.key} className="pn-in" defaultValue={f.value} rows={f.multiline ? 8 : 3} maxLength={f.max}
        required={f.required} aria-describedby={described} aria-invalid={msg ? true : undefined} />
      <span className="pn-dim pn-xsmall" id={`h-${id}`}>{f.hint}{/caracteres/.test(f.hint) ? '' : ` Hasta ${f.max} caracteres.`}{f.multiline ? ' Una línea en blanco separa los párrafos.' : ''}</span>
      {f.draft && (
        <p className="pn-xsmall pn-ct-live" id={`d-${id}`}>
          <span className="pn-chip is-warn">Borrador</span>{' '}
          {f.draftBy ? `De ${f.draftBy}${f.draftAt ? `, ${ago(f.draftAt)}` : ''}. ` : ''}En la web ahora: <q>{f.live || '(vacío)'}</q>
        </p>
      )}
      {msg && <p className="pn-xsmall pn-ct-error" id={`e-${id}`}>{msg}</p>}
    </div>
  );
}

function Legal({ v }: { v: SectionView }) {
  const [first, ...rest] = v.section.legal!;
  return (
    <>
      <p className="pn-note is-warn" role="note">Sin bromas · revisado fuera del panel. Las páginas legales viven en el código y las revisa la gestoría antes de cambiar una coma: desde aquí no se editan.</p>
      <div className="pn-field">
        <span className="pn-m">{first!.label}</span>
        <p className="pn-flat"><Link href={first!.href} className="pn-ct-link">Ver «{first!.label}» en la web</Link></p>
        <span className="pn-dim pn-xsmall">Sin bromas. Los customs no admiten desistimiento.</span>
      </div>
      <div className="pn-field">
        <span className="pn-m">Las demás páginas legales</span>
        <ul className="pn-ct-legal">
          {rest.map((l) => <li key={l.href}><Link href={l.href} className="pn-ct-link">{l.label}</Link></li>)}
        </ul>
      </div>
    </>
  );
}

export default async function Contenido({ searchParams }: { searchParams: Promise<{ seccion?: string; aviso?: string; error?: string; campo?: string }> }) {
  await requireStaff('contenido');
  const sp = await searchParams;
  const section = parseSection(sp.seccion);
  let rows = null;
  try {
    rows = await contentRows();
  } catch (e) {
    console.error('panel: contenido', (e as Error).message);
  }
  const v = sectionView(section, rows ?? []);
  const when = sectionWhens(rows ?? []);
  const fieldError = sp.campo && v.fields.some((f) => f.key === sp.campo) ? sp.error : undefined;
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Control · textos de la tienda</span>
          <h1>Contenido web</h1>
          <p>Cambia textos sin tocar código. Los legales van aparte y sin bromas.</p>
        </div>
        <div className="pn-actions">
          <Link className="pn-btn" href={section.href}>Ver la web</Link>
          {!section.legal && rows && (
            <form action={publishContent}>
              <input type="hidden" name="seccion" value={section.id} />
              <button type="submit" className="pn-btn is-main">Publicar cambios</button>
            </form>
          )}
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.error} />
      <div className="pn-ct">
        <SectionNav current={section} when={when} />
        <section className="pn-card pn-ct-edit" aria-labelledby="seccion-titulo">
          <div className="pn-ct-head">
            <h2 id="seccion-titulo">{v.section.title}</h2>
            <span className="pn-chips">
              {v.drafts > 0 && <span className="pn-m">{v.drafts === 1 ? '1 texto por publicar' : `${v.drafts} textos por publicar`}</span>}
              <span className={`pn-chip ${v.state.tone === 'ok' ? 'is-ok' : 'is-warn'}`}>{v.state.label}</span>
            </span>
          </div>
          {!rows ? (
            <p className="pn-note is-bad" role="alert">No se han podido cargar los textos. Recarga la página; si sigue, avisa. La web sigue con los suyos.</p>
          ) : section.legal ? (
            <Legal v={v} />
          ) : (
            <form action={saveContent} className="pn-ct-form" id="textos">
              <input type="hidden" name="seccion" value={section.id} />
              {v.fields.map((f) => <Field key={f.key} f={f} error={fieldError && f.key === sp.campo ? fieldError : undefined} />)}
              <div className="pn-ct-foot">
                <button type="submit" className="pn-btn">Guardar borrador</button>
                <Link className="pn-btn" href={`/panel/contenido/historial?seccion=${section.id}`}>Historial de cambios</Link>
                <Link className="pn-btn" href={`/panel/contenido/vista-previa?seccion=${section.id}`}>Vista previa</Link>
              </div>
            </form>
          )}
        </section>
      </div>
    </>
  );
}
