// Límite de tasa en memoria para las rutas públicas.
// Cada instancia del servidor lleva su propia cuenta: frena el abuso trivial
// (ráfagas desde una misma IP) sin añadir dependencias ni estado compartido.
const VENTANA_MS = 10 * 60 * 1000;
const MAX_POR_VENTANA = 5;
const MAX_CLAVES = 5000;

// El formulario manda un correo a la dirección que nombre el cuerpo. El límite por IP
// no impide repartir envíos entre muchas direcciones, así que hay dos topes más:
// por destinatario (dos intentos por hora: uno y su reintento) y global por instancia.
export const LIMITE_POR_DESTINO = 2;
export const VENTANA_DESTINO_MS = 60 * 60 * 1000;
export const LIMITE_GLOBAL = 40;
export const VENTANA_GLOBAL_MS = 60 * 60 * 1000;

const cubos = new Map();

function purgar(ahora) {
  // Cada cubo recuerda su ventana: el de destinatario dura una hora y el de IP diez
  // minutos, así que no se pueden comparar todos contra el mismo plazo.
  for (const [clave, cubo] of cubos) {
    if (ahora - cubo.inicio >= cubo.ventanaMs) cubos.delete(clave)
  }
  // Si tras purgar no queda hueco para la clave que está a punto de entrar, se desaloja
  // por orden de inserción (las más antiguas primero). Sin esto, una ráfaga de IPs
  // distintas hace crecer el Map sin límite.
  if (cubos.size < MAX_CLAVES) return
  for (const clave of cubos.keys()) {
    if (cubos.size < MAX_CLAVES) break
    cubos.delete(clave)
  }
}

export function claveCliente(request, ambito = 'anon') {
  // x-real-ip lo fija el proxy (Vercel lo sobrescribe). Si no está, se toma el ÚLTIMO
  // salto de X-Forwarded-For, que es el que añade el proxy de confianza: el primero lo
  // puede escribir el cliente y sirve para saltarse el límite cambiándolo en cada envío.
  const real = (request.headers.get('x-real-ip') || '').trim()
  const reenviada = request.headers.get('x-forwarded-for') || ''
  const ultimo = reenviada
    .split(',')
    .map((parte) => parte.trim())
    .filter(Boolean)
    .pop() || ''
  const ip = real || ultimo || 'desconocida'
  return `${ambito}:${ip}`
}

// La dirección se normaliza para que mayúsculas y espacios no abran cubos distintos.
export function claveDestino(email) {
  return `destino:${String(email || '').trim().toLowerCase()}`;
}

export function comprobarLimite(clave, { limite = MAX_POR_VENTANA, ventanaMs = VENTANA_MS } = {}) {
  const ahora = Date.now();
  purgar(ahora);

  const cubo = cubos.get(clave);
  if (!cubo || ahora - cubo.inicio >= ventanaMs) {
    cubos.set(clave, { inicio: ahora, cuenta: 1, ventanaMs });
    return { ok: true, restantes: limite - 1, reintentarEn: 0 };
  }

  cubo.cuenta += 1;
  if (cubo.cuenta > limite) {
    return { ok: false, restantes: 0, reintentarEn: Math.ceil((cubo.inicio + ventanaMs - ahora) / 1000) };
  }
  return { ok: true, restantes: limite - cubo.cuenta, reintentarEn: 0 };
}

export function reiniciarLimites() {
  cubos.clear();
}

// Solo para pruebas: comprueba que el Map no crece sin cota.
export function tamanoLimites() {
  return cubos.size;
}
