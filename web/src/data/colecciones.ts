/*
 * Colecciones de SOAPBRXND (editorial, no catálogo): fotos de campaña y prendas.
 * Las prendas son reales; las fotos están hechas con IA. Lo que se vende está en el Market (Supabase).
 */

export type Foto = { src: string; alt: string };
export type PiezaColeccion = { nombre: string; foto: Foto; trasera?: Foto; insulto: string };
export type Coleccion = {
  slug: string;
  nombre: string;
  carpeta: string;
  resumen: string;
  looks: Foto[];
  piezas: PiezaColeccion[];
};

const f = (slug: string, file: string, alt: string): Foto => ({ src: `/colecciones/${slug}/${file}.webp`, alt });

export const COLECCIONES: Coleccion[] = [
  {
    slug: 'organic-fusion',
    nombre: 'Organic Fusion',
    carpeta: 'A',
    resumen: 'Una cazadora de capas con el borde ondulado y un pantalón acolchado con pespuntes de curvas de nivel. Gris, hormigón y paciencia que no tenía.',
    looks: [
      f('organic-fusion', 'look-4', 'Modelo agachado con la cazadora de capas y el pantalón acolchado'),
      f('organic-fusion', 'look-3', 'Modelo de frente con los brazos sobre la cabeza'),
      f('organic-fusion', 'look-2', 'Modelo de espaldas'),
      f('organic-fusion', 'look-1', 'Modelo inclinado hacia delante, de lado'),
      f('organic-fusion', 'look-5', 'Modelo de frente, con la cazadora abierta'),
    ],
    piezas: [
      {
        nombre: 'Cazadora de capas',
        foto: f('organic-fusion', 'prenda-1', 'Cazadora de capas grises, delante'),
        trasera: f('organic-fusion', 'prenda-2', 'Cazadora de capas grises, detrás'),
        insulto: 'Tres capas cortadas a mano con forma de charco. Si te preguntan qué es, di que fue un accidente. Lo fue.',
      },
      {
        nombre: 'Pantalón acolchado',
        foto: f('organic-fusion', 'prenda-3', 'Pantalón acolchado con pespuntes curvos, delante'),
        trasera: f('organic-fusion', 'prenda-4', 'Pantalón acolchado con pespuntes curvos, detrás'),
        insulto: 'Pespunteé cada curva a máquina. Todas. Ahora parece un mapa de un sitio al que no quiero volver.',
      },
    ],
  },
  {
    slug: 'sweet-temptation',
    nombre: 'Sweet Temptation',
    carpeta: 'B',
    resumen: 'Chaqueta rosa con capucha y estrellas rojas aplicadas con el pespunte a la vista, con pantalón estampado a juego. Para peques que no saben lo que me costó.',
    looks: [
      f('sweet-temptation', 'look-2', 'Niño saltando con los brazos arriba entre caramelos'),
      f('sweet-temptation', 'look-1', 'Niño sentado en el suelo entre chucherías'),
      f('sweet-temptation', 'look-3', 'Niño corriendo de espaldas'),
      f('sweet-temptation', 'look-4', 'Niño de frente con la capucha puesta'),
    ],
    piezas: [
      {
        nombre: 'Chaqueta de estrellas',
        foto: f('sweet-temptation', 'prenda-1', 'Chaqueta rosa con estrellas rojas, delante'),
        trasera: f('sweet-temptation', 'prenda-2', 'Chaqueta rosa con estrellas rojas, detrás'),
        insulto: 'Once estrellas aplicadas a mano. Conté cada una mientras me preguntaba qué hice con mi vida.',
      },
    ],
  },
];

export function coleccion(slug: string): Coleccion | null {
  return COLECCIONES.find((c) => c.slug === slug) ?? null;
}
