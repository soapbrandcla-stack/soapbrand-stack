import Link from 'next/link';
import { CopyButton } from '@/components/panel/CopyButton';
import { Flash } from '@/components/panel/Flash';
import { siteUrl } from '@/lib/env';
import { isDemo } from '@/modules/catalog/source';
import { ACCESS, requireStaff, ROLE_LABEL, type Role } from '@/modules/panel/auth';
import { PAYMENT_METHODS } from '@/modules/payments/stripe';
import { inviteMember, revokeInvite, saveCompany, saveSettings, setMemberActive, setMemberRole } from '@/modules/settings/actions';
import {
  activeChangeError, amountText, COMPANY_MAX, INVITE_DAYS, INVITE_TEXT, inviteMessage, inviteStatus, paymentMethodLabels, roleChangeError,
  roleMatrix, ROLES, SETTINGS_ERROR_TEXT, SETTINGS_FIELDS, SETTINGS_LIMITS, STRIPE_CHIP, type Company, type InviteRow, type Member, type SettingsField,
  type ShopSettings,
} from '@/modules/settings/domain';
import { currentStripeMode, getSettings, getTeam } from '@/modules/settings/source';

export const metadata = { title: 'Ajustes y equipo' };

type Search = { aviso?: string; error?: string; campo?: string; invitar?: string; persona?: string; invitacion?: string };

const day = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });
/** Mensaje corto junto a la caja (el largo va arriba, en el aviso). */
const FIELD_HINT: Record<string, string> = {
  taxId: 'NIF, NIE o CIF de 9 caracteres.', email: 'Un correo con pinta de correo.',
  legalName: `Hasta ${COMPANY_MAX.legalName} caracteres.`, address: `Hasta ${COMPANY_MAX.address} caracteres, en una línea.`,
};
function fieldError(sp: Search, field: string): string | null {
  if (!sp.error || sp.campo !== field) return null;
  const lim = SETTINGS_LIMITS[field as SettingsField];
  if (lim) return sp.error === 'settings_amount' ? 'No se entiende: escribe euros, como 4,90.' : `De ${amountText(lim.min)} a ${amountText(lim.max)}.`;
  return FIELD_HINT[field] ?? 'Revisa este dato.';
}

export default async function Ajustes({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff('ajustes');
  const sp = await searchParams;
  let data: { s: Awaited<ReturnType<typeof getSettings>>; team: Awaited<ReturnType<typeof getTeam>> } | null = null;
  try {
    const [s, team] = await Promise.all([getSettings(), getTeam()]);
    data = { s, team };
  } catch (e) {
    console.error('panel: ajustes', (e as Error).message);
  }
  return (
    <>
      <header className="pn-head">
        <div>
          <span className="pn-m">Control · solo dueño</span>
          <h1>Ajustes y equipo</h1>
          <p>Quién entra, qué puede tocar y cómo se cobra y se envía.</p>
        </div>
      </header>
      <Flash aviso={sp.aviso} error={sp.campo ? undefined : sp.error} />
      {sp.campo && sp.error && <p className="pn-note is-bad" role="alert">{SETTINGS_ERROR_TEXT[sp.error] ?? 'Revisa los datos marcados.'}</p>}
      {!data ? (
        <div className="pn-card pn-empty" role="alert">
          <span className="pn-pin">Vaya</span>
          <span>No se han podido cargar los ajustes. Recarga la página; si sigue, avisa.</span>
        </div>
      ) : (
        <div className="pn-aj-grid">
          <Team members={data.team.members} invites={data.team.invites} sp={sp} />
          <Matrix />
          <Payments />
          <Shipping settings={data.s.settings} sp={sp} />
          <CompanyCard company={data.s.company} sp={sp} demo={isDemo()} />
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------------- equipo
function Team({ members, invites, sp }: { members: Member[]; invites: InviteRow[]; sp: Search }) {
  const picked = members.find((m) => m.id === sp.persona) ?? null;
  return (
    <section className="pn-card pn-flush" aria-labelledby="equipo" id="equipo-card">
      <div className="pn-aj-head">
        <h2 id="equipo">Equipo</h2>
        <Link className="pn-btn pn-aj-invite-btn" href="/panel/ajustes?invitar=1#invitar">Invitar</Link>
      </div>
      <div className="pn-scroll">
        <table className="pn-t pn-aj-t">
          <thead><tr><th scope="col" className="pn-aj-w44">Persona</th><th scope="col" className="pn-aj-w28">Rol</th><th scope="col" className="pn-aj-w28">Código 2 pasos</th></tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className={m.active ? undefined : 'pn-dim'}>
                <th scope="row"><span className="pn-aj-who">
                  <span className={m.name.startsWith('[') ? 'pn-dim' : undefined}>{m.name}</span>
                  {m.me ? <span className="pn-dim pn-xsmall"> (tú)</span> : (
                    <Link className="pn-aj-change" href={`/panel/ajustes?persona=${encodeURIComponent(m.id)}#persona`}
                      aria-label={`Cambiar rol o acceso: ${m.name}, ${ROLE_LABEL[m.role]}`}>Cambiar</Link>
                  )}
                </span></th>
                <td>{ROLE_LABEL[m.role]}{!m.active && <> <span className="pn-chip">Desactivado</span></>}</td>
                <td>{m.mfa ? <span className="pn-chip is-ok">Activo</span> : <span className="pn-chip is-hot">Pendiente</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked && <MemberForm m={picked} members={members} />}
      {sp.invitar === '1' && <InviteForm sp={sp} />}
      <Invites invites={invites} highlight={sp.invitacion} />
    </section>
  );
}

function MemberForm({ m, members }: { m: Member; members: Member[] }) {
  const me = members.find((x) => x.me)?.id ?? '';
  const off = activeChangeError(members, me, m.id, !m.active);
  return (
    <div className="pn-aj-more" id="persona">
      <h3>{m.name} · {ROLE_LABEL[m.role]}</h3>
      {m.me ? <p className="pn-small pn-dim">Es tu fila: tu rol y tu acceso los cambia otro dueño.</p> : (
        <>
          <form action={setMemberRole} className="pn-inline">
            <input type="hidden" name="id" value={m.id} />
            <label className="pn-field"><span className="pn-m">Rol</span>
              <select className="pn-in" name="rol" defaultValue={m.role}>
                {ROLES.map((r) => <option key={r} value={r} disabled={r !== m.role && roleChangeError(members, me, m.id, r) !== null}>{ROLE_LABEL[r]}</option>)}
              </select>
            </label>
            <button className="pn-btn" type="submit">Cambiar rol</button>
          </form>
          <form action={setMemberActive} className="pn-inline">
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="activo" value={m.active ? '0' : '1'} />
            <button className="pn-btn" type="submit" disabled={off !== null}>{m.active ? 'Desactivar' : 'Reactivar'}</button>
            <span className="pn-dim pn-xsmall">{off ? SETTINGS_ERROR_TEXT[off] : m.active ? 'Desactivar corta su acceso al momento, aunque tenga la sesión abierta.' : 'Vuelve a entrar con su correo y su código de app.'}</span>
          </form>
        </>
      )}
      <Link className="pn-aj-change" href="/panel/ajustes#equipo">Cerrar</Link>
    </div>
  );
}

function InviteForm({ sp }: { sp: Search }) {
  const err = (f: string) => (sp.error === 'invalid_invite' && sp.campo === f ? 'Revisa este dato.' : null);
  const input = (f: string) => ({ 'aria-invalid': err(f) ? true : undefined, 'aria-describedby': err(f) ? `inv-${f}-e` : undefined });
  return (
    <form action={inviteMember} className="pn-aj-more" id="invitar" aria-labelledby="invitar-t">
      <h3 id="invitar-t">Invitar a alguien</h3>
      <div className="pn-aj-fields">
        <label className="pn-field is-wide"><span className="pn-m">Correo</span>
          <input className="pn-in" type="email" name="correo" required maxLength={254} autoComplete="off" {...input('email')} />
          {err('email') && <span className="pn-aj-err" id="inv-email-e">Un correo con pinta de correo.</span>}
        </label>
        <label className="pn-field"><span className="pn-m">Nombre</span>
          <input className="pn-in" name="nombre" required maxLength={80} autoComplete="off" {...input('name')} />
          {err('name') && <span className="pn-aj-err" id="inv-name-e">De 1 a 80 caracteres.</span>}
        </label>
        <label className="pn-field"><span className="pn-m">Rol</span>
          <select className="pn-in" name="rol" defaultValue="tienda" {...input('role')}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </label>
      </div>
      <p className="pn-small pn-dim">No se manda ningún correo. Al crearla verás el texto para pasárselo a mano: «{INVITE_TEXT}» Caduca a los {INVITE_DAYS} días.</p>
      <div className="pn-actions">
        <button className="pn-btn is-main" type="submit">Crear invitación</button>
        <Link className="pn-aj-change" href="/panel/ajustes#equipo">Cancelar</Link>
      </div>
    </form>
  );
}

function Invites({ invites, highlight }: { invites: InviteRow[]; highlight?: string }) {
  if (!invites.length) return null;
  const site = siteUrl();
  return (
    <div className="pn-aj-more" id="invitaciones">
      <h3>Invitaciones pendientes</h3>
      <ul className="pn-rows">
        {invites.map((i) => {
          const st = inviteStatus(i);
          return (
            <li key={i.id} className="pn-aj-invite">
              <div className="pn-inline is-spread">
                <span className="pn-stack-tight"><span>{i.name} · {ROLE_LABEL[i.role]}</span><span className="pn-dim pn-xsmall pn-break">{i.email}</span></span>
                <span className={st === 'pendiente' ? 'pn-chip is-warn' : 'pn-chip'}>{st === 'pendiente' ? `Caduca el ${day(i.expires_at)}` : 'Caducada'}</span>
              </div>
              {st === 'pendiente' && (
                <details open={i.id === highlight}>
                  <summary className="pn-small">Texto para pasárselo a mano</summary>
                  <pre className="pn-aj-msg">{inviteMessage(i.email, site)}</pre>
                  <CopyButton text={inviteMessage(i.email, site)} label="Copiar el texto" />
                </details>
              )}
              <form action={revokeInvite} className="pn-inline">
                <input type="hidden" name="id" value={i.id} />
                <button className="pn-btn is-small pn-aj-small" type="submit">Revocar</button>
                {i.invited_by && <span className="pn-dim pn-xsmall">Invitó {i.invited_by}, el {day(i.created_at)}.</span>}
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --------------------------------------------------------------------------- qué ve cada rol
function Matrix() {
  const rows = roleMatrix();
  const also = (['contenido', 'inicio'] as const).map((s) => `${s === 'contenido' ? 'Contenido web' : 'Inicio'}: ${ACCESS[s].map((r: Role) => ROLE_LABEL[r]).join(', ')}`);
  return (
    <section className="pn-card pn-flush" aria-labelledby="roles">
      <div className="pn-aj-head"><h2 id="roles">Qué ve cada rol</h2></div>
      <div className="pn-scroll">
        <table className="pn-t pn-aj-t">
          <thead><tr><th scope="col" className="pn-aj-w40">Sección</th>{ROLES.map((r) => <th key={r} scope="col" className="is-c pn-aj-w20">{ROLE_LABEL[r]}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {ROLES.map((r) => <td key={r} className={row.cells[r] === 'Sí' ? 'is-c' : 'is-c pn-dim'}>{row.cells[r]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pn-dim pn-xsmall pn-aj-foot">{also.join(' · ')}. Solo el dueño cambia roles.</p>
    </section>
  );
}

// --------------------------------------------------------------------------- cobros
function Payments() {
  const chip = STRIPE_CHIP[currentStripeMode()];
  return (
    <section className="pn-card" aria-labelledby="cobros">
      <div className="pn-card-head pn-aj-flat"><h2 id="cobros">Cobros · Stripe Checkout</h2>
        <span className={chip.tone === 'warn' ? 'pn-chip is-warn' : chip.tone === 'hot' ? 'pn-chip is-hot' : 'pn-chip'}>{chip.label}</span></div>
      {chip.alert && <p className="pn-alert" role="alert">{chip.alert}</p>}
      <ul className="pn-rows" aria-label="Métodos de pago del checkout">
        {paymentMethodLabels(PAYMENT_METHODS).map((m) => (
          <li key={m} className="pn-check"><span>{m}</span><span className="pn-chip is-ok">En el checkout</span></li>
        ))}
      </ul>
      <span className="pn-dim pn-small">Las claves viven en Vercel, nunca aquí. Pasar a modo real lo hace el dueño.</span>
    </section>
  );
}

// --------------------------------------------------------------------------- envíos y taller
function Shipping({ settings, sp }: { settings: ShopSettings; sp: Search }) {
  return (
    <section className="pn-card" aria-labelledby="envios-t" id="envios">
      <h2 id="envios-t">Envíos y taller</h2>
      <form action={saveSettings} className="pn-stack pn-gap">
        <div className="pn-aj-fields">
          {SETTINGS_FIELDS.map((f) => {
            const err = fieldError(sp, f.field);
            return (
              <label key={f.field} className="pn-field"><span className="pn-m">{f.label}</span>
                <input className="pn-in pn-mono" type="text" inputMode="decimal" name={f.name} required maxLength={20}
                  defaultValue={amountText(settings[f.field], f.perHour)} aria-invalid={err ? true : undefined}
                  aria-describedby={err ? `e-${f.name}` : 'envios-limites'} />
                {err && <span className="pn-aj-err" id={`e-${f.name}`}>{err}</span>}
              </label>
            );
          })}
        </div>
        <span className="pn-dim pn-xsmall" id="envios-limites">Envíos de 0 a 50 € (0 = gratis), «Gratis desde» de 10 a 1.000 € y tarifa de 1 a 200 €/h. IVA incluido.</span>
        <span className="pn-dim pn-small">Canarias, Ceuta y Melilla: sin envío por ahora. La tarifa de taller alimenta los márgenes de piezas y customs.</span>
        <div><button className="pn-btn" type="submit">Guardar envíos y tarifa</button></div>
      </form>
    </section>
  );
}

// --------------------------------------------------------------------------- datos de empresa
function CompanyCard({ company, sp, demo }: { company: Company; sp: Search; demo: boolean }) {
  const fields: { key: keyof Company; name: string; label: string; max: number; type?: string; wide?: boolean }[] = [
    { key: 'legalName', name: 'razon', label: 'Razón social', max: COMPANY_MAX.legalName, wide: true },
    { key: 'taxId', name: 'nif', label: 'NIF', max: 20 },
    { key: 'email', name: 'correo', label: 'Correo de contacto', max: COMPANY_MAX.email, type: 'email' },
    { key: 'address', name: 'domicilio', label: 'Domicilio', max: COMPANY_MAX.address, wide: true },
  ];
  const empty = !Object.values(company).some(Boolean);
  return (
    <section className="pn-card" aria-labelledby="empresa-t" id="empresa">
      <h2 id="empresa-t">Datos de empresa</h2>
      <form action={saveCompany} className="pn-stack pn-gap">
        <div className="pn-aj-fields">
          {fields.map((f) => {
            const err = fieldError(sp, f.key);
            return (
              <label key={f.key} className={'pn-field' + (f.wide ? ' is-wide' : '')}><span className="pn-m">{f.label}</span>
                <input className={'pn-in' + (f.key === 'taxId' ? ' pn-mono' : '')} type={f.type ?? 'text'} name={f.name} maxLength={f.max}
                  defaultValue={company[f.key]} autoComplete="off" aria-invalid={err ? true : undefined} aria-describedby={err ? `e-${f.name}` : 'empresa-nota'} />
                {err && <span className="pn-aj-err" id={`e-${f.name}`}>{err}</span>}
              </label>
            );
          })}
        </div>
        {demo && empty && <span className="pn-dim pn-xsmall">TODO-MATERIAL: faltan los datos de empresa.</span>}
        <span className="pn-dim pn-small" id="empresa-nota">Para documentos internos (presupuestos y facturas). No se muestran en la tienda: las páginas legales siguen con [PENDIENTE].</span>
        <div><button className="pn-btn" type="submit">Guardar datos de empresa</button></div>
      </form>
    </section>
  );
}
