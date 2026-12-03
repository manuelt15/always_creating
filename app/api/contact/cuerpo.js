// Lectura del cuerpo con tope real en bytes.
// request.text() espera a tener el cuerpo entero en memoria y el tope posterior mide
// unidades UTF-16, así que un cuerpo con acentos podía pesar el doble de lo permitido.
// Aquí se corta el flujo en cuanto se pasa del tope, sin terminar de leer.
export class CuerpoDemasiadoGrande extends Error {
  constructor() {
    super('Cuerpo demasiado grande');
    this.name = 'CuerpoDemasiadoGrande';
  }
}

export async function leerCuerpoLimitado(request, maxBytes) {
  const declarado = Number(request.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > maxBytes) {
    throw new CuerpoDemasiadoGrande();
  }

  if (!request.body) return '';

  const lector = request.body.getReader();
  const trozos = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value?.byteLength || 0;
      if (total > maxBytes) {
        await lector.cancel().catch(() => {});
        throw new CuerpoDemasiadoGrande();
      }
      trozos.push(value);
    }
  } finally {
    lector.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let posicion = 0;
  for (const trozo of trozos) {
    bytes.set(trozo, posicion);
    posicion += trozo.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
