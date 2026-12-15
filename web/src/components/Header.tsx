import Link from 'next/link';
import { CONTACTO } from '@/data/expediente';
import { readCartCount } from '@/modules/checkout/server';
import { Fichaje } from './expediente/Fichaje';
import { Tabs } from './expediente/Tabs';

export async function Header() {
  const n = await readCartCount();
  return (
    <>
      <div className="x-bar x-mono">
        <span>EXPEDIENTE Nº 001 — SOAPBRXND</span>
        <Fichaje />
        <span>ESTADO: <span className="x-red">QUEMADO</span></span>
      </div>
      <header className="x-top">
        <div className="x-top-in">
          <Link href="/" className="x-logo"><span className="x-emblem" aria-hidden="true" />SOAPBRXND</Link>
          <nav aria-label="Secciones"><Tabs /></nav>
          <Link href="/bolsa" className="x-bag">Bolsa <span data-testid="bag-count">{n}</span></Link>
        </div>
      </header>
    </>
  );
}

export function Footer() {
  return (
    <footer className="tk-foot">
      <span>SOAPBRXND · NIF {CONTACTO.nif} · <a href={`mailto:${CONTACTO.email}`}>{CONTACTO.email}</a></span>
      <span>PAGOS: TARJETA · LINK · PAYPAL · BIZUM</span>
      <nav aria-label="Legal">
        <Link href="/lavanderia">Lavandería</Link>
        <Link href="/drops">Drops</Link>
        <Link href="/artes">Artes</Link>
        <Link href="/legal/envios">Envíos</Link>
        <Link href="/legal/devoluciones">Devoluciones</Link>
        <Link href="/legal/condiciones">Condiciones</Link>
        <Link href="/legal/privacidad">Privacidad</Link>
        <Link href="/legal/cookies">Cookies</Link>
        <Link href="/legal/aviso-legal">Aviso legal</Link>
      </nav>
    </footer>
  );
}
