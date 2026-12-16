'use server';
/*
 * Acceso al panel en tres pasos (Supabase Auth):
 *   1. email de trabajo → código de un solo uso por correo (sin crear usuarios nuevos)
 *   2. código del correo → sesión aal1
 *   3. código de la app de autenticación (TOTP) → sesión aal2. La primera vez, alta del factor
 *      (solo para quien está en el equipo y aún no tiene app; se pide con un POST, nunca al pintar).
 * Mismo mensaje exista o no el email, para no revelar quién trabaja aquí.
 */
import { redirect } from 'next/navigation';
import { isDemo } from '@/modules/catalog/source';
import { EMAIL_RE as EMAIL } from '@/lib/email';
import { supabaseUser } from '@/lib/supabase-server';

const CODE = /^\d{6}$/;
const go = (q: string) => redirect(`/panel/acceso?${q}`);

export async function requestCode(f: FormData): Promise<void> {
  if (isDemo()) redirect('/panel');
  const email = String(f.get('email') ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) go('error=email');
  const db = await supabaseUser();
  const { error } = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error && error.status === 429) go(`paso=correo&email=${encodeURIComponent(email)}&error=espera`);
  go(`paso=correo&email=${encodeURIComponent(email)}`);
}

export async function verifyEmailCode(f: FormData): Promise<void> {
  if (isDemo()) redirect('/panel');
  const email = String(f.get('email') ?? '').trim().toLowerCase();
  const token = String(f.get('codigo') ?? '').replace(/\s/g, '');
  const back = `paso=correo&email=${encodeURIComponent(email)}`;
  if (!EMAIL.test(email) || !CODE.test(token)) go(`${back}&error=codigo`);
  const db = await supabaseUser();
  const { error } = await db.auth.verifyOtp({ email, token, type: 'email' });
  if (error) go(`${back}&error=codigo`);
  // Antes de seguir (y de dar de alta ningún factor), ¿es del equipo?
  const { data: me } = await db.rpc('admin_whoami');
  if (!me) {
    await db.auth.signOut();
    go('error=equipo');
  }
  const { data } = await db.auth.mfa.listFactors();
  go((data?.totp ?? []).some((x) => x.status === 'verified') ? 'paso=app' : 'paso=alta');
}

export type EnrollState = { factor?: { id: string; qr: string; secret: string }; error?: 'sesion' | 'equipo' | 'ya' };

/** Alta del TOTP (POST desde el paso «alta»): solo del equipo y sin otra app ya verificada. */
export async function startEnrollment(): Promise<EnrollState> {
  if (isDemo()) redirect('/panel');
  const db = await supabaseUser();
  const { data: me } = await db.rpc('admin_whoami');
  if (!me) return { error: 'equipo' };
  const { data: list } = await db.auth.mfa.listFactors();
  if ((list?.totp ?? []).some((x) => x.status === 'verified')) return { error: 'ya' };
  for (const f of list?.all ?? []) if (f.factor_type === 'totp' && f.status === 'unverified') await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Panel SOAPBRXND' });
  if (error || !data) return { error: 'sesion' };
  return { factor: { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

export async function verifyAppCode(f: FormData): Promise<void> {
  if (isDemo()) redirect('/panel');
  const code = String(f.get('codigo') ?? '').replace(/\s/g, '');
  const enrolling = String(f.get('alta') ?? '') === '1';
  const step = enrolling ? 'paso=alta' : 'paso=app';
  if (!CODE.test(code)) go(`${step}&error=codigo`);
  const db = await supabaseUser();
  const { data: list } = await db.auth.mfa.listFactors();
  const factorId = enrolling ? String(f.get('factor') ?? '') : list?.totp.find((x) => x.status === 'verified')?.id;
  if (!factorId) go('error=sesion');
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: factorId!, code });
  if (error) go(`${step}&error=codigo`);
  const { data: me } = await db.rpc('admin_whoami');
  if (!me) {
    await db.auth.signOut();
    go('error=equipo');
  }
  redirect('/panel');
}

export async function signOut(): Promise<void> {
  if (!isDemo()) await (await supabaseUser()).auth.signOut();
  redirect('/panel/acceso?salida=1');
}
