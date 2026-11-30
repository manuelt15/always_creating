// Vida del enlace de confirmación del doble opt-in.
// Pasados estos días el token deja de valer, aunque el mensaje sigue guardado
// sin confirmar (su conservación es otra decisión).
export const VIDA_TOKEN_MS = 7 * 24 * 60 * 60 * 1000

export function tokenVigente(createdAt, ahora = new Date()) {
  if (!createdAt) return false
  const nacimiento = new Date(createdAt).getTime()
  if (Number.isNaN(nacimiento)) return false
  return ahora.getTime() - nacimiento < VIDA_TOKEN_MS
}
