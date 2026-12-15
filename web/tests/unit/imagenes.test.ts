import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { anchosPara, choques, convertir, leerAnchos, mismaCarpeta, nombreWeb, originales } from '../../scripts/imagenes-lib.ts';

describe('anchosPara', () => {
  it('nunca agranda: un original de 1500 px sale a 640, 1280 y 1500', () => {
    expect(anchosPara(1500, [640, 1280, 2000])).toEqual([640, 1280, 1500]);
  });
  it('un original pequeño sale solo a su tamaño', () => {
    expect(anchosPara(500, [640, 1280])).toEqual([500]);
  });
});

describe('nombres', () => {
  it('quita tildes, mayúsculas y espacios', () => {
    expect(nombreWeb('/fotos/Look 1 FINAL — Diseño.JPG')).toBe('look-1-final-diseno');
  });
  it('detecta originales que se pisarían', () => {
    expect(choques(['a/Look 1.jpg', 'a/look_1.png', 'a/look-2.png'])).toEqual([['look-1', ['a/Look 1.jpg', 'a/look_1.png']]]);
  });
  it('la salida no puede ser la carpeta de originales', () => {
    expect(mismaCarpeta('fotos', './fotos/')).toBe(true);
    expect(mismaCarpeta('fotos', 'public/fotos')).toBe(false);
  });
});

describe('leerAnchos', () => {
  it('lee la lista y rechaza valores raros', () => {
    expect(leerAnchos('640, 1280')).toEqual([640, 1280]);
    expect(leerAnchos(undefined)).toEqual([]);
    expect(() => leerAnchos('640,grande')).toThrow(/anchos no válidos/);
  });
});

describe('convertir', () => {
  it('saca el maestro WebP y AVIF (y los anchos pedidos), con la orientación aplicada y sin metadatos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'imagenes-'));
    const original = join(dir, 'Prueba Gorda.png');
    // Imagen de prueba generada aquí (no es material de producto): 1500×1000, con EXIF de orientación 6 (girada 90°).
    const png = await sharp({ create: { width: 1500, height: 1000, channels: 3, background: '#ff3a2f' } }).png().withMetadata({ orientation: 6 }).toBuffer();
    await writeFile(original, png);
    await writeFile(join(dir, 'notas.txt'), 'no es una foto');

    expect(await originales(dir)).toEqual([original]);
    const salidas = await convertir(original, join(dir, 'out'), [640]);
    expect(salidas.map((s) => s.fichero.slice(s.fichero.lastIndexOf('/') + 1))).toEqual([
      'prueba-gorda.webp', 'prueba-gorda.avif', 'prueba-gorda-640.webp', 'prueba-gorda-640.avif',
    ]);
    // Girada: el maestro mide 1000×1500.
    expect(salidas[0]).toMatchObject({ ancho: 1000, alto: 1500 });
    const meta = await sharp(salidas[0]!.fichero).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
  });
});
