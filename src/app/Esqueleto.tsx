/** Contenido provisional mientras carga una página del servidor (loading.tsx). */
export default function Esqueleto({ ancho = false, qr = false, tarjetas = 2 }: { ancho?: boolean; qr?: boolean; tarjetas?: number }) {
  return (
    <main className={ancho ? "ancho" : undefined} aria-busy="true" aria-label="Cargando">
      <div className="esqueleto titulo" />
      {qr && (
        <div className="card centro">
          <div className="esqueleto qr-hueco" />
          <div className="esqueleto linea" />
          <div className="esqueleto linea media" />
        </div>
      )}
      {Array.from({ length: tarjetas }, (_, i) => (
        <div className="card" key={i}>
          <div className="esqueleto linea corta" />
          <div className="esqueleto bloque mt-12" />
        </div>
      ))}
    </main>
  );
}
