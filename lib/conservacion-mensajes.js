// Conservación de los mensajes del formulario: 12 meses desde que llegan.
// El vencimiento se calcula desde createdAt (no desde confirmadoEn) y lo usa
// el índice TTL del modelo. El cálculo vive aquí, puro, para poder probarlo.
export const MESES_CONSERVACION = 12

export function vencimientoMensaje(createdAt) {
  if (!createdAt) return null
  const creado = new Date(createdAt)
  if (Number.isNaN(creado.getTime())) return null
  const vence = new Date(creado)
  vence.setUTCMonth(vence.getUTCMonth() + MESES_CONSERVACION)
  return vence
}

export function mensajeVencido(createdAt, ahora = new Date()) {
  const vence = vencimientoMensaje(createdAt)
  if (!vence) return false
  return vence.getTime() <= ahora.getTime()
}

// Los mensajes anteriores al índice TTL no tienen vencimiento y Mongo nunca los borraría.
// Este plan calcula lo que falta por rellenar; el script de scripts/ lo aplica.
export function planRellenoVencimiento(docs = []) {
  return (docs || [])
    .filter((doc) => doc && !doc.vencimiento)
    .map((doc) => ({ id: doc._id, vencimiento: vencimientoMensaje(doc.createdAt) }))
    .filter((cambio) => cambio.vencimiento instanceof Date)
}
