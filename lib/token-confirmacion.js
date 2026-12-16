import { createHash } from 'node:crypto'

// En la base de datos solo se guarda el sha256 del token. El correo lleva el token en
// claro (es lo único que conoce quien lo recibe).
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

// Filtro de búsqueda por token: solo por el hash. El hash está en producción desde el
// 2026-12-09; toda fila con el token en claro es anterior y ya pasó los 7 días de vida del
// enlace (tokenVigente la rechazaría), así que no hay confirmación legítima que perder.
// El campo `token` sigue en el modelo solo porque la confirmación y el script de
// conservación lo vacían; no se busca por él.
export function filtroToken(token) {
  return { tokenHash: hashToken(token) }
}

// Tiempo que dura el reclamo de la entrega. Al confirmar, la ruta marca el mensaje como
// «entrega en curso» y no entrega nadie más mientras el reclamo está vivo; si la función se
// corta antes de acabar, pasado este plazo el mismo enlace puede reclamar y entregar.
export const ESPERA_RECLAMO_MS = 5 * 60 * 1000

// Mensaje confirmado cuya entrega empezó hace más de ESPERA_RECLAMO_MS y nunca terminó.
// Los confirmados anteriores a este cambio no tienen reclamo (entregaReclamadaEn ausente) y
// $lt no casa con un campo ausente: se dan por entregados y no se reenvían.
export function filtroReintentoEntrega(ahora = new Date()) {
  return {
    confirmado: true,
    entregadoEn: null,
    entregaReclamadaEn: { $lt: new Date(ahora.getTime() - ESPERA_RECLAMO_MS) },
  }
}

// Lo que el enlace puede confirmar o entregar: un mensaje sin confirmar, o uno confirmado
// cuya entrega quedó a medias.
export function filtroConfirmable(ahora = new Date()) {
  return { $or: [{ confirmado: false }, filtroReintentoEntrega(ahora)] }
}

// Vida del enlace de confirmación del doble opt-in.
// Pasados estos días el token deja de valer y el mensaje sin confirmar se borra con él
// (lib/conservacion-mensajes.js usa este mismo plazo para el vencimiento).
export const VIDA_TOKEN_MS = 7 * 24 * 60 * 60 * 1000

// El token es un randomUUID. Lo que no tenga esa forma no llega a la base de datos
// ni se pinta en el formulario de confirmación.
export const TOKEN_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function tokenVigente(createdAt, ahora = new Date()) {
  if (!createdAt) return false
  const nacimiento = new Date(createdAt).getTime()
  if (Number.isNaN(nacimiento)) return false
  return ahora.getTime() - nacimiento < VIDA_TOKEN_MS
}
