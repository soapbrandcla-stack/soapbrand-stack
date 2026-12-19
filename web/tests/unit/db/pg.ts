/*
 * Base de datos de prueba: Postgres real en memoria (PGlite) con los roles de
 * Supabase, la migración y la semilla. Una base nueva por prueba.
 */
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { SEED } from '@/data/seed';
import { seedSql } from '@/data/seed-sql';

const DIR = new URL('../../../supabase/migrations/', import.meta.url);
const MIGRATIONS = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, DIR), 'utf8'));

// Lo mínimo de Supabase Auth: auth.users, auth.mfa_factors (con los mismos tipos
// enumerados que Supabase), auth.uid() y auth.jwt() leen los claims de la sesión.
const AUTH_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create type auth.factor_type as enum ('totp', 'webauthn', 'phone');
  create type auth.factor_status as enum ('unverified', 'verified');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade,
    friendly_name text, factor_type auth.factor_type not null, status auth.factor_status not null, secret text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
`;

// Lo mínimo de Supabase Storage para probar las políticas del bucket «productos» (opcional).
const STORAGE_STUB = `
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text not null, owner uuid, created_at timestamptz not null default now(), unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
`;

export async function freshDb(opts: { storage?: boolean } = {}): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;`);
  await db.exec(AUTH_STUB);
  if (opts.storage) await db.exec(STORAGE_STUB);
  for (const m of MIGRATIONS) await db.exec(m);
  await db.exec(seedSql(SEED));
  // Fechas relativas a hoy: el drop 01 abierto, el 02 anunciado y el 03 con llave.
  await db.exec(`
    update public.drops set opens_at = now() - interval '1 day' where slug = 'first-signal';
    update public.drops set announce_at = now() - interval '1 day', opens_at = now() + interval '10 days' where slug = 'visual-pack-001';
    update public.drops set key_opens_at = now() - interval '1 day', opens_at = now() + interval '30 days' where slug = 'locked-drop';
  `);
  return db;
}

export async function as<T = Record<string, unknown>>(db: PGlite, role: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

/** Como un usuario del panel con su sesión (aal2 por defecto). */
export async function asUser<T = Record<string, unknown>>(db: PGlite, user: string | null, sql: string, params: unknown[] = [], aal = 'aal2'): Promise<T[]> {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [user ? JSON.stringify({ sub: user, aal, role: 'authenticated' }) : '']);
  try {
    return await as<T>(db, 'authenticated', sql, params);
  } finally {
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}

/** Da de alta a alguien del equipo y devuelve su id. */
export async function addStaff(db: PGlite, role: 'dueno' | 'tienda' | 'taller', name: string = role): Promise<string> {
  const id = randomUUID();
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${name}@soapbrxnd.test`]);
  await db.query('insert into public.staff (user_id, name, role) values ($1, $2, $3)', [id, name, role]);
  return id;
}

/** Alguien con cuenta en Auth (correo confirmado) que aún no es del equipo; devuelve su id. */
export async function addUser(db: PGlite, email: string, confirmed = true): Promise<string> {
  const id = randomUUID();
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)', [id, email, confirmed ? new Date().toISOString() : null]);
  return id;
}

/** Un factor de MFA (por defecto, app TOTP verificada). */
export async function addFactor(db: PGlite, user: string, status: 'verified' | 'unverified' = 'verified', type: 'totp' | 'webauthn' | 'phone' = 'totp'): Promise<void> {
  await db.query(`insert into auth.mfa_factors (user_id, factor_type, status, secret) values ($1, $2::auth.factor_type, $3::auth.factor_status, 'SECRETO')`, [user, type, status]);
}

export const CONTACT = {
  email: 'ana@example.com', full_name: 'Ana Pompa', phone: '600 000 000',
  address_line1: 'Calle del Jabón 1', postal_code: '28001', city: 'Madrid', province: 'Madrid',
};

export type Summary = {
  order_id: string; number: number; status: string; items_cents: number; shipping_cents: number;
  total_cents: number; reserved_until: string; email: string;
  lines: { variant_id: string; sku: string; product_name: string; variant_label: string; quantity: number; unit_cents: number }[];
};

export async function createOrder(db: PGlite, items: { variant_id: string; quantity: number }[], opts: { request?: string; contact?: object; hold?: number } = {}): Promise<Summary> {
  const rows = await as<{ r: Summary }>(db, 'service_role', 'select public.checkout_create($1::uuid, $2::jsonb, $3::jsonb, $4::int) as r', [
    opts.request ?? randomUUID(), JSON.stringify(items), JSON.stringify(opts.contact ?? CONTACT), opts.hold ?? 30,
  ]);
  return rows[0]!.r;
}

export async function availableOf(db: PGlite, variantId: string): Promise<number> {
  const rows = await as<{ available: number }>(db, 'anon', 'select available from public.catalog_variants where variant_id = $1', [variantId]);
  return rows[0]?.available ?? -1;
}

export async function stockOf(db: PGlite, variantId: string): Promise<number> {
  return (await db.query<{ stock: number }>('select stock from public.variants where id = $1', [variantId])).rows[0]!.stock;
}

export const variantId = (slug: string, option: string) => {
  const p = SEED.products.find((x) => x.slug === slug)!;
  return SEED.variants.find((v) => v.productId === p.id && Object.values(v.options)[0] === option)!.id;
};
