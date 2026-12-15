// Prepara fotos para la web (maestro WebP + AVIF de hasta 2000 px, sin metadatos):
//   pnpm imagenes <carpeta-de-originales> <carpeta-de-salida> [anchos extra separados por comas]
// Ejemplo: pnpm imagenes ~/Descargas/organic-fusion public/colecciones/organic-fusion
//          pnpm imagenes ~/Descargas/organic-fusion /tmp/redes 1080
import { choques, convertir, leerAnchos, mismaCarpeta, originales } from './imagenes-lib.ts';

const [entrada, salida, anchosArg] = process.argv.slice(2);
if (!entrada || !salida) {
  console.error('Uso: pnpm imagenes <carpeta-de-originales> <carpeta-de-salida> [640,1280]');
  process.exit(1);
}
if (mismaCarpeta(entrada, salida)) {
  console.error('La carpeta de salida tiene que ser distinta de la de originales.');
  process.exit(1);
}
const anchos = leerAnchos(anchosArg);
const fotos = await originales(entrada);
if (fotos.length === 0) {
  console.error(`No hay fotos (jpg, png, webp, tiff, avif) en ${entrada}`);
  process.exit(1);
}
const repetidos = choques(fotos);
if (repetidos.length) {
  for (const [nombre, fs] of repetidos) console.error(`Mismo nombre «${nombre}» para: ${fs.join(', ')}`);
  console.error('Renombra esos originales para que no se pisen.');
  process.exit(1);
}
const kb = (n: number) => `${Math.round(n / 1024)} KB`;
let fallos = 0;
for (const foto of fotos) {
  try {
    const salidas = await convertir(foto, salida, anchos);
    console.log(foto);
    for (const s of salidas) console.log(`  → ${s.fichero} (${s.ancho}×${s.alto}, ${kb(s.bytes)})`);
  } catch (e) {
    fallos++;
    console.error(`✗ ${foto}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log(`${fotos.length - fallos} de ${fotos.length} foto(s) en ${salida}`);
if (fallos) process.exit(1);
