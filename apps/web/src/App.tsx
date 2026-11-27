import { BASES } from '@citec/shared';
import { useEffect, useState } from 'react';

type EstadoApi = 'consultando' | 'disponible' | 'sin conexión';

/** Pantalla provisional de REQ-001: confirma que la web, la API y el paquete compartido se hablan. */
export function App() {
  const [estadoApi, setEstadoApi] = useState<EstadoApi>('consultando');

  useEffect(() => {
    const control = new AbortController();
    fetch('/api/health', { signal: control.signal })
      .then((respuesta) => setEstadoApi(respuesta.ok ? 'disponible' : 'sin conexión'))
      .catch(() => {
        if (!control.signal.aborted) setEstadoApi('sin conexión');
      });
    return () => control.abort();
  }, []);

  return (
    <main>
      <h1>CITEC · Control de servicios</h1>
      <p>
        API: <strong>{estadoApi}</strong>
      </p>
      <p>Bases: {BASES.map((base) => base.nombre).join(', ')}</p>
    </main>
  );
}
