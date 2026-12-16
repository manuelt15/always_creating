// Límite de tasa para las rutas públicas.
// El contador vive en Mongo (colección `ratelimits`), no en memoria: en Vercel cada
// invocación puede caer en otra instancia y cada arranque en frío empezaría de cero, con
// lo que el tope real sería «instancias × arranques». Un documento por clave y ventana,
// incrementado con $inc atómico.
import { createHash } from 'node:crypto'
import { connectDB } from '@/lib/mongodb'

const VENTANA_MS = 10 * 60 * 1000;
const MAX_POR_VENTANA = 5;
const COLECCION = 'ratelimits';

// Si Mongo falla al contar, se RECHAZA (como un tope superado), no se deja pasar: un
// control antiabuso que se abre cuando falla la base de datos no controla nada. Tampoco
// cuesta disponibilidad real: el formulario y la confirmación necesitan Mongo igualmente.
const REINTENTAR_SI_FALLA_S = 30;

// El formulario manda un correo a la dirección que nombre el cuerpo. El límite por IP
// no impide repartir envíos entre muchas direcciones, así que hay dos topes más:
// por destinatario (dos intentos por hora: uno y su reintento) y global del sitio.
export const LIMITE_POR_DESTINO = 2;
export const VENTANA_DESTINO_MS = 60 * 60 * 1000;
export const LIMITE_GLOBAL = 40;
export const VENTANA_GLOBAL_MS = 60 * 60 * 1000;
// Una IP no puede gastar más de esta parte del cupo global en una ventana global (1/8): hacen falta
// LIMITE_GLOBAL / LIMITE_GLOBAL_POR_IP = 8 IPs distintas para cerrar el formulario a todos.
// Sin este tope, el límite por IP (5 por 10 min = 30 por hora) dejaba que 2 IPs lo agotaran.
export const LIMITE_GLOBAL_POR_IP = 5;

async function coleccionLimites() {
  const conexion = await connectDB();
  return conexion.connection.db.collection(COLECCION);
}

// El TTL limpia los documentos caducados, pero Mongo lo ejecuta cada ~60 s y sin garantía:
// por eso la ventana se evalúa siempre con `inicio`, no con la existencia del documento.
let indiceTtl = null;
let falloIndiceRegistrado = false;
function asegurarIndice(coleccion) {
  if (!indiceTtl) {
    indiceTtl = coleccion
      .createIndex({ expiraEn: 1 }, { expireAfterSeconds: 0 })
      .then(() => true)
      .catch((err) => {
        indiceTtl = null; // se reintenta en la siguiente llamada
        // El motivo se registra una vez, no en cada petición mientras siga fallando.
        if (!falloIndiceRegistrado) {
          falloIndiceRegistrado = true;
          console.error('Rate limit index error:', err.message);
        }
        return false;
      });
  }
  return indiceTtl;
}

// IP del cliente, o null si ninguna cabecera la trae. En Vercel la fijan sus propios proxies
// (x-real-ip y el último salto de x-forwarded-for, que sobrescribe lo que mande el cliente);
// sin ellas (otro despliegue, una prueba) no hay IP fiable.
export function ipDe(request) {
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
  return real || ultimo || null
}

export function claveCliente(request, ambito = 'anon') {
  return `${ambito}:${ipDe(request) || 'desconocida'}`
}

// La dirección se normaliza para que mayúsculas, espacios y alias no abran cubos distintos:
// la etiqueta `+algo` se quita en cualquier dominio y los puntos solo en Gmail, donde
// ana.b@gmail.com y anab@gmail.com son el mismo buzón (en otros dominios no se sabe).
const DOMINIOS_GMAIL = new Set(['gmail.com', 'googlemail.com']);

export function claveDestino(email) {
  const direccion = String(email || '').trim().toLowerCase();
  const arroba = direccion.lastIndexOf('@');
  if (arroba < 0) return `destino:${direccion}`;
  let local = direccion.slice(0, arroba);
  const dominio = direccion.slice(arroba + 1);
  const mas = local.indexOf('+');
  if (mas >= 0) local = local.slice(0, mas);
  if (DOMINIOS_GMAIL.has(dominio)) local = local.replaceAll('.', '');
  return `destino:${local}@${dominio}`;
}

// La clave lleva IP, correo o el token de confirmación: en la base va hasheada, para que
// el contador no deje en claro lo que el resto del sistema ya protege (token hasheado).
const idDe = (clave) => createHash('sha256').update(clave).digest('hex');

async function contar(coleccion, clave, ventanaMs, incremento = 1) {
  const _id = idDe(clave);
  // Hasta tres vueltas: dos peticiones que crean o reinician a la vez pueden pisarse
  // (clave duplicada en el upsert, o reinicio ganado por otra). Se vuelve a leer y ya.
  for (let intento = 0; intento < 3; intento += 1) {
    const ahora = Date.now();
    let doc;
    try {
      doc = await coleccion.findOneAndUpdate(
        { _id },
        {
          $inc: { cuenta: incremento },
          $setOnInsert: { inicio: ahora, expiraEn: new Date(ahora + ventanaMs) },
        },
        { upsert: true, returnDocument: 'after' },
      );
    } catch (err) {
      if (err?.code === 11000) continue;
      throw err;
    }

    if (ahora - doc.inicio < ventanaMs) return { doc, ahora };

    // Ventana caducada: se reinicia solo si nadie lo ha hecho ya (el filtro lleva el
    // `inicio` que se leyó). Si otra petición ganó, se vuelve a contar sobre el suyo.
    const reiniciado = await coleccion.findOneAndUpdate(
      { _id, inicio: doc.inicio },
      { $set: { inicio: ahora, cuenta: incremento, expiraEn: new Date(ahora + ventanaMs) } },
      { returnDocument: 'after' },
    );
    if (reiniciado) return { doc: reiniciado, ahora };
  }
  throw new Error('Rate limit: contención en la ventana');
}

// `incremento: 0` solo mira (y abre la ventana si no la hay) sin gastar cupo: sirve para
// conocer el `inicio` de la ventana de otro cubo antes de contar contra él.
export async function comprobarLimite(clave, { limite = MAX_POR_VENTANA, ventanaMs = VENTANA_MS, incremento = 1 } = {}) {
  try {
    const coleccion = await coleccionLimites();
    // Sin índice TTL los contadores no caducarían nunca: se falla cerrado y no se cuenta.
    const indiceListo = await asegurarIndice(coleccion);
    if (!indiceListo) {
      return { ok: false, restantes: 0, reintentarEn: REINTENTAR_SI_FALLA_S, fallo: true };
    }
    const { doc, ahora } = await contar(coleccion, clave, ventanaMs, incremento);

    if (doc.cuenta > limite) {
      return { ok: false, restantes: 0, reintentarEn: Math.ceil((doc.inicio + ventanaMs - ahora) / 1000), inicio: doc.inicio };
    }
    return { ok: true, restantes: limite - doc.cuenta, reintentarEn: 0, inicio: doc.inicio };
  } catch (err) {
    // Solo el mensaje: la clave lleva IP o correo y no va al log.
    console.error('Rate limit error:', err.message);
    return { ok: false, restantes: 0, reintentarEn: REINTENTAR_SI_FALLA_S, fallo: true };
  }
}

// Solo para pruebas: vacía la colección.
export async function reiniciarLimites() {
  indiceTtl = null;
  falloIndiceRegistrado = false;
  const coleccion = await coleccionLimites();
  await coleccion.deleteMany({});
}
