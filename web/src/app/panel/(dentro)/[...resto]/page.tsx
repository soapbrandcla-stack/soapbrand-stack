import { notFound } from 'next/navigation';

/*
 * Cualquier dirección bajo /panel que no existe cae aquí y pinta el «no está»
 * del panel (dentro de su marco, con su menú), nunca la 404 de la tienda.
 */
export default function PanelMissing(): never {
  notFound();
}
