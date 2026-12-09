// Conservación de los mensajes del formulario, según la política de privacidad:
//   - sin confirmar: se borra al caducar el enlace de confirmación (7 días);
//   - confirmado: 12 meses desde que llegó.
// Ambos plazos cuentan desde createdAt (no desde confirmadoEn) y los usa el índice TTL
// del modelo. El cálculo vive aquí, puro, para poder probarlo.
import { VIDA_TOKEN_MS, hashToken } from './token-confirmacion.js'

export const MESES_CONSERVACION = 12

// Por defecto, sin confirmar: el plazo corto es el que cumple lo publicado; olvidar el
// segundo argumento no puede dejar un mensaje sin confirmar a 12 meses.
export function vencimientoMensaje(createdAt, confirmado = false) {
  if (!createdAt) return null
  const creado = new Date(createdAt)
  if (Number.isNaN(creado.getTime())) return null
  if (!confirmado) return new Date(creado.getTime() + VIDA_TOKEN_MS)
  const vence = new Date(creado)
  vence.setUTCMonth(vence.getUTCMonth() + MESES_CONSERVACION)
  return vence
}

export function mensajeVencido(createdAt, ahora = new Date(), confirmado = false) {
  const vence = vencimientoMensaje(createdAt, confirmado)
  if (!vence) return false
  return vence.getTime() <= ahora.getTime()
}

// Lo que el script de conservación tiene que corregir en la colección:
//   - mensajes sin vencimiento (anteriores al índice TTL, que Mongo nunca borraría);
//   - mensajes sin confirmar con un vencimiento distinto del de 7 días (los anteriores a
//     esta política, que quedaron a 12 meses);
//   - mensajes con el token en claro: sin tokenHash (o con uno distinto) se escribe el hash;
//     con el tokenHash ya correcto solo se vacía el claro (migración a medias).
// Si no consta que el mensaje esté sin confirmar (confirmado distinto de false), se
// aplica el plazo largo: borrar de más es lo irreversible.
export function planRellenoVencimiento(docs = []) {
  const plan = []
  for (const doc of docs || []) {
    if (!doc) continue
    const sinConfirmar = doc.confirmado === false
    const esperado = vencimientoMensaje(doc.createdAt, !sinConfirmar)
    const cambio = { id: doc._id }
    const actual = doc.vencimiento ? new Date(doc.vencimiento) : null
    if (esperado instanceof Date) {
      if (!actual) {
        cambio.vencimiento = esperado
      } else if (sinConfirmar && actual.getTime() !== esperado.getTime()) {
        cambio.vencimiento = esperado
        cambio.vencimientoAnterior = actual
      }
    }
    if (doc.token) {
      const hash = hashToken(doc.token)
      if (doc.tokenHash !== hash) {
        // Sin hash, o con uno que no es el de este token: se escribe el correcto.
        cambio.tokenHash = hash
      } else {
        // Migración a medias: el hash ya está bien y el claro sigue ahí. Solo se vacía.
        cambio.limpiarToken = true
      }
    }
    if (cambio.vencimiento || cambio.tokenHash || cambio.limpiarToken) plan.push(cambio)
  }
  return plan
}
