import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { anchosPara, convertir, nombreWeb, originales } from '../../scripts/imagenes-lib.ts';

describe('anchosPara', () => {
  it('nunca agranda: un original de 1500 px sale a 640, 1280 y 1500', () => {
    expect(anchosPara(1500)).toEqual([640, 1280, 1500]);
  });
  it('un original grande sale a todos los anchos', () => {
    expect(anchosPara(4000)).toEqual([640, 1280, 2000]);
  });
  it('un original pequeño sale solo a su tamaño', () => {
    expect(anchosPara(500)).toEqual([500]);
  });
});

describe('nombreWeb', () => {
  it('quita tildes, mayúsculas y espacios', () => {
    expect(nombreWeb('/fotos/Look 1 FINAL — Diseño.JPG')).toBe('look-1-final-diseno');
  });
});

describe('convertir', () => {
  it('saca WebP y AVIF en cada ancho, con la orientación aplicada y sin metadatos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'imagenes-'));
    const original = join(dir, 'Prueba Gorda.png');
    // Imagen de prueba generada aquí (no es material de producto): 1500×1000, con EXIF de orientación 6 (girada 90°).
    const png = await sharp({ create: { width: 1500, height: 1000, channels: 3, background: '#ff3a2f' } }).png().withMetadata({ orientation: 6 }).toBuffer();
    await writeFile(original, png);
    await writeFile(join(dir, 'notas.txt'), 'no es una foto');

    expect(await originales(dir)).toEqual([original]);
    const salidas = await convertir(original, join(dir, 'out'));
    expect(salidas.map((s) => `${s.ancho}.${s.formato}`)).toEqual(['640.webp', '640.avif', '1000.webp', '1000.avif']);
    // Girada: el ancho real es 1000 y el alto 1500.
    expect(salidas.find((s) => s.ancho === 1000)?.alto).toBe(1500);
    const meta = await sharp(salidas[0]!.fichero).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(salidas[0]!.fichero.endsWith('prueba-gorda-640.webp')).toBe(true);
  });
});
