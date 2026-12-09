// Conservación de los mensajes de contacto: crea y verifica el índice TTL y rellena
// el vencimiento de los mensajes anteriores al índice.
//
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs            (simulación)
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs --aplicar  (escribe)
//
// No imprime direcciones ni contenido: solo cuántos documentos toca.
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import ModeloContacto from '../lib/models/ContactMessage.js'
import { planRellenoVencimiento } from '../lib/conservacion-mensajes.js'

export const aplicar = process.argv.includes('--aplicar')

// La simulación no debe escribir nada, ni siquiera esquema: autoIndex evita los índices al
// conectar y autoCreate evita el createCollection que Mongoose lanza por cada modelo.
// Con --aplicar el índice se pide de forma explícita.
export const OPCIONES_CONEXION = {
  serverSelectionTimeoutMS: 10_000,
  autoIndex: false,
  autoCreate: false,
}

// El índice del modelo se declara con expireAfterSeconds 0. Cualquier otro valor deja los
// documentos sin caducar (o caduca antes de tiempo), así que no basta con que exista.
export function indiceTtlValido(indices = []) {
  return (
    indices.find(
      (indice) => indice.key?.vencimiento === 1 && indice.expireAfterSeconds === 0,
    ) || null
  )
}

export async function conservarMensajes({
  ContactMessage,
  escribir = false,
  log = console.log,
  simulacionPrevia = null,
  ahora = new Date(),
} = {}) {
  // Los que no tienen vencimiento, los sin confirmar (pueden seguir a 12 meses) y los que
  // aún guardan el token en claro. El plan decide cuáles necesitan cambio de verdad.
  const pendientes = await ContactMessage.find(
    {
      $or: [
        { vencimiento: null },
        { confirmado: false },
        { token: { $exists: true, $ne: null } },
      ],
    },
    { createdAt: 1, confirmado: 1, vencimiento: 1, token: 1, tokenHash: 1 },
  ).lean()
  const plan = planRellenoVencimiento(pendientes)
  const sinVencimiento = pendientes.filter((doc) => !doc.vencimiento).length
  // Un vencimiento que ya pasó haría que el índice TTL borrara el mensaje en cuanto se escriba.
  const vencidos = plan.filter((c) => c.vencimiento && c.vencimiento.getTime() <= ahora.getTime()).length

  log(`Mensajes sin vencimiento: ${sinVencimiento}`)
  log(`Con vencimiento a corregir o rellenar: ${plan.filter((c) => c.vencimiento).length}`)
  log(`Con el token en claro por migrar a hash: ${plan.filter((c) => c.tokenHash).length}`)
  log(`Con el token en claro por vaciar (hash ya correcto): ${plan.filter((c) => c.limpiarToken).length}`)
  log(`Mensajes ya vencidos en el plan: ${vencidos}`)

  if (!escribir) {
    log('Simulación. Ejecuta con --aplicar para escribir.')
    return { aplicado: false, simulacion: true, ttl: null, plan, restantes: sinVencimiento, vencidos }
  } else {
    // Con --aplicar, antes de tocar nada: la simulación de esta misma ejecución y ningún
    // mensaje que el índice TTL fuera a borrar al instante.
    if (!simulacionPrevia || simulacionPrevia.simulacion !== true) {
      log('--aplicar exige haber corrido la simulación en esta misma ejecución. No se escribe nada.')
      return { aplicado: false, ttl: null, plan, vencidos, error: 'sin-simulacion' }
    }
    if (vencidos > 0) {
      log(
        `Hay ${vencidos} mensajes ya vencidos: escribir su vencimiento los borraría al instante. ` +
          'No se escribe nada; revisa antes si deben conservarse.',
      )
      return { aplicado: false, ttl: null, plan, vencidos, error: 'vencidos' }
    }
    // El índice va antes del relleno: si la creación falla, no se escriben fechas que
    // nada vaya a caducar y el script puede repetirse sin dejar trabajo a medias.
    await ContactMessage.createIndexes()
    const indices = await ContactMessage.collection.indexes()
    const ttl = indiceTtlValido(indices)
    if (!ttl) {
      log('Índice TTL: no se ha podido crear o no exige expireAfterSeconds 0')
      return { aplicado: false, ttl: null, plan, error: 'ttl' }
    }
    log(`Índice TTL: ${ttl.name}`)

    if (plan.length > 0) {
      const resultado = await ContactMessage.bulkWrite(
        plan.map(({ id, vencimiento, vencimientoAnterior, tokenHash, limpiarToken }) => {
          const $set = {}
          const update = { $set }
          // Sin vencimiento: solo se rellena si sigue vacío. Corrección de un sin confirmar:
          // solo si sigue sin confirmar y con el valor que se leyó (si lo confirmaron
          // entretanto, ya tiene su vencimiento de 12 meses y no se pisa).
          const filter = { _id: id }
          if (vencimiento) {
            $set.vencimiento = vencimiento
            if (vencimientoAnterior) {
              filter.vencimiento = vencimientoAnterior
              filter.confirmado = false
            } else {
              filter.vencimiento = null
            }
          }
          // Migración del token: se escribe el hash y solo entonces se vacía el claro.
          if (tokenHash) {
            $set.tokenHash = tokenHash
            update.$unset = { token: 1 }
          } else if (limpiarToken) {
            // El hash ya está bien: solo se vacía el claro, sin recalcular nada.
            update.$unset = { token: 1 }
          }
          return { updateOne: { filter, update } }
        }),
      )
      log(`Actualizados: ${resultado.modifiedCount}`)
    }

    const restantes = await ContactMessage.countDocuments({ vencimiento: null })
    log(`Sin vencimiento tras el relleno: ${restantes}`)
    return { aplicado: true, ttl, plan, restantes }
  }
}

async function principal() {
  if (!process.env.MONGODB_URI) {
    console.error('Falta MONGODB_URI. Pásala con --env-file=.env.local')
    process.exitCode = 1
    return
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, OPCIONES_CONEXION)
    // La simulación va siempre primero, también con --aplicar: la escritura la exige.
    const simulacion = await conservarMensajes({ ContactMessage: ModeloContacto, escribir: false })
    if (!aplicar) return
    const resultado = await conservarMensajes({
      ContactMessage: ModeloContacto,
      escribir: true,
      simulacionPrevia: simulacion,
    })
    if (resultado.error || !resultado.ttl || resultado.restantes > 0) process.exitCode = 1
  } catch (err) {
    console.error('Conservación:', err.message)
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}

const ejecutadoDirectamente =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href

if (ejecutadoDirectamente) {
  await principal()
}
