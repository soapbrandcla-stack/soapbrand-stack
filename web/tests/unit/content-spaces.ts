/*
 * Corpus común de espacios para Contenido web: lo pasan cleanText (TS,
 * tests/unit/content.test.ts) y private.content_clean (PGlite,
 * tests/unit/db/content.test.ts), y los dos deben dar lo mismo. Todos los
 * espacios que `\s` de JavaScript reconoce, más alguno que NO es espacio.
 */
export const SPACE_CHARS = [
  '\t', '\n', '\v', '\f', '\r', ' ', '\u00a0', '\u1680', '\u2000', '\u2005', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff',
];

/** [clave, texto de entrada, resultado esperado]. */
export const SPACE_CORPUS: [string, string, string][] = [
  ...SPACE_CHARS.map((c): [string, string, string] => ['portada.boton', `${c}Ver${c}${c}lo${c}que queda${c}`, 'Ver lo que queda']),
  // No son espacios: se quedan (U+200B es de ancho cero, U+180E ya no es espacio en Unicode).
  ['portada.boton', 'Ver\u200blo', 'Ver\u200blo'],
  ['portada.boton', 'Ver\u180elo', 'Ver\u180elo'],
  // Varios párrafos: solo espacio, tabulador, \f, \v y espacio duro dentro de cada línea.
  ['bio.quienes', '\u00a0Uno\u00a0\u00a0dos\u00a0\n\n\n\u00a0Tres\u3000cuatro', 'Uno dos\n\nTres\u3000cuatro'],
];
