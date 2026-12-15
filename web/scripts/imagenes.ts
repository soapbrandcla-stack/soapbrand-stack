// Prepara fotos para la web en WebP y AVIF, en varios anchos:
//   pnpm imagenes <carpeta-de-originales> <carpeta-de-salida> [anchos separados por comas]
// Ejemplo: pnpm imagenes ~/Descargas/organic-fusion public/colecciones/organic-fusion 640,1280,2000
import { ANCHOS, convertir, originales } from './imagenes-lib.ts';

const [entrada, salida, anchosArg] = process.argv.slice(2);
if (!entrada || !salida) {
  console.error('Uso: pnpm imagenes <carpeta-de-originales> <carpeta-de-salida> [640,1280,2000]');
  process.exit(1);
}
const anchos = anchosArg ? anchosArg.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0) : [...ANCHOS];
const fotos = await originales(entrada);
if (fotos.length === 0) {
  console.error(`No hay fotos (jpg, png, webp, tiff, avif) en ${entrada}`);
  process.exit(1);
}
const kb = (n: number) => `${Math.round(n / 1024)} KB`;
for (const foto of fotos) {
  const salidas = await convertir(foto, salida, anchos);
  console.log(foto);
  for (const s of salidas) console.log(`  → ${s.fichero} (${s.ancho}×${s.alto}, ${kb(s.bytes)})`);
}
console.log(`${fotos.length} foto(s) en ${salida}`);
