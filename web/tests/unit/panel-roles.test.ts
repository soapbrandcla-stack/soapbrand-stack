import { describe, expect, it } from 'vitest';
import { ACCESS, canSee, type Role, type Section } from '@/modules/panel/roles';

/*
 * Matriz de la spec general (2026-12-15-backoffice-crm-design.md):
 *   Dueño: todo.
 *   Tienda: pedidos, market, drops (colecciones), clientes, customs, contenido; pide reembolsos.
 *   Taller: solo Taller y ver pedidos.
 * Inicio es la puerta de entrada de todos.
 */
const SPEC: Record<Role, Section[]> = {
  dueno: ['inicio', 'pedidos', 'market', 'colecciones', 'customs', 'clientes', 'taller', 'finanzas', 'contenido', 'ajustes'],
  tienda: ['inicio', 'pedidos', 'market', 'colecciones', 'clientes', 'customs', 'contenido'],
  taller: ['inicio', 'taller', 'pedidos'],
};

describe('quién ve qué en el panel', () => {
  for (const role of Object.keys(SPEC) as Role[]) {
    it(`${role}: exactamente las secciones de la spec`, () => {
      const sections = Object.keys(ACCESS) as Section[];
      expect(sections.filter((s) => canSee(role, s)).sort()).toEqual([...SPEC[role]].sort());
    });
  }
});
