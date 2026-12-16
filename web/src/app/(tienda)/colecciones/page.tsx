import { Carpetas } from '@/components/expediente/Blocks';

export const metadata = { title: 'Colecciones', description: 'Organic Fusion y Sweet Temptation: las carpetas archivadas de SOAPBRXND.', alternates: { canonical: '/colecciones' } };

export default function Colecciones() {
  return (
    <>
      <p className="x-mono">01 COLECCIONES · CARPETAS ARCHIVADAS</p>
      <h1>Colecciones</h1>
      <p className="x-lede" style={{ marginBottom: 32 }}>Las prendas son reales. Las fotos están hechas con IA, porque ni para eso me quedaban ganas.</p>
      <Carpetas />
    </>
  );
}
