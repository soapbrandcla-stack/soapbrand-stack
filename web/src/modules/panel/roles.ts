/*
 * Roles del panel y qué secciones ve cada uno (spec general, «Roles»):
 *   dueño  → todo
 *   tienda → pedidos, market, colecciones y drops, clientes, customs, contenido (pide reembolsos)
 *   taller → solo Taller y ver pedidos
 * Inicio es la entrada de todos. El permiso real lo dan las funciones admin_* en la base:
 * cuando una sección tenga funciones, su require_role debe seguir esta misma matriz.
 */
export type Role = 'dueno' | 'tienda' | 'taller';

export const ROLE_LABEL: Record<Role, string> = { dueno: 'Dueño', tienda: 'Tienda', taller: 'Taller' };

export type Section = 'inicio' | 'pedidos' | 'market' | 'colecciones' | 'customs' | 'clientes' | 'taller' | 'finanzas' | 'contenido' | 'ajustes';

export const ACCESS: Record<Section, Role[]> = {
  inicio: ['dueno', 'tienda', 'taller'],
  pedidos: ['dueno', 'tienda', 'taller'], // el taller solo los ve
  market: ['dueno', 'tienda'], colecciones: ['dueno', 'tienda'],
  customs: ['dueno', 'tienda'], clientes: ['dueno', 'tienda'],
  taller: ['dueno', 'taller'], finanzas: ['dueno'], contenido: ['dueno', 'tienda'], ajustes: ['dueno'],
};

export const canSee = (role: Role, s: Section) => ACCESS[s].includes(role);

/** Secciones que un rol ve pero no cambia (spec: el taller solo VE los pedidos). */
export const READ_ONLY: Partial<Record<Section, Role[]>> = { pedidos: ['taller'] };

/** Reembolsos (spec): el dueño los hace, la tienda los pide y el taller, nada. */
export const REFUNDS: Record<Role, 'hace' | 'pide' | null> = { dueno: 'hace', tienda: 'pide', taller: null };
