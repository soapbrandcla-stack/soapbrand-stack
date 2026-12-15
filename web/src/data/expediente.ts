/* Textos fijos de la web Expediente. Lo que está entre corchetes falta por confirmar. */

export const ESLOGAN = "Are you sure you're going to wear this shit???";

export const CONTACTO = { email: 'soapbrand.exe@gmail.com', nif: '[NIF PENDIENTE]', ciudad: '[CIUDAD PENDIENTE]' };

export const FRANJA = ['PIEZAS ÚNICAS', 'NO HAY REPOSICIÓN', 'NO INSISTAS', 'HECHO CON DESGANA', 'LO VENDIDO SE ARCHIVA'];

/** Parte de horas de la portada: la biografía en pequeño. */
export const PARTE_DE_HORAS: { dia: string; tarea: string; horas: number }[] = [
  { dia: 'Lunes', tarea: 'Coser. Llorar un poco.', horas: 11 },
  { dia: 'Martes', tarea: 'Descoser lo del lunes.', horas: 9 },
  { dia: 'Miércoles', tarea: 'Logo para un cliente que no paga.', horas: 7 },
  { dia: 'Jueves', tarea: 'Fotos. Odiarlas.', horas: 10 },
  { dia: 'Viernes', tarea: 'Contestar «¿precio?» por DM.', horas: 12 },
];

export const SECCIONES = [
  { n: '01', href: '/colecciones', label: 'Colecciones' },
  { n: '02', href: '/biografia', label: 'Biografía' },
  { n: '03', href: '/grafico', label: 'Diseño gráfico' },
  { n: '04', href: '/archivo', label: 'Archivo' },
  { n: '05', href: '/market', label: 'Market' },
  { n: '06', href: '/customs', label: 'Customs' },
] as const;

/** Trabajos de diseño gráfico. Sin imágenes todavía: se enseñan como fichas. */
export const GRAFICO: { codigo: string; titulo: string; tipo: string; nota: string }[] = [
  { codigo: 'G-001', titulo: 'Emblema SOAPBRXND', tipo: 'Identidad', nota: 'Tres óvalos, tres corazones y las ganas justas. Es lo único que me gusta de todo esto.' },
  { codigo: 'G-002', titulo: 'Neón «this shit???»', tipo: 'Lettering', nota: 'Caligrafía hecha a mano, letra a letra, para insultarte en rojo.' },
  { codigo: 'G-003', titulo: 'Alfombrilla «get nak*ed»', tipo: 'Lettering', nota: 'La pusimos en la puerta de la lavandería. Nadie se limpia los pies.' },
  { codigo: 'G-004', titulo: '[Trabajo pendiente]', tipo: '[Tipo]', nota: 'Aquí irán carteles, vídeos y publicidad cuando me digan cuáles se pueden enseñar.' },
];
