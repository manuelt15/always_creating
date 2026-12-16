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
