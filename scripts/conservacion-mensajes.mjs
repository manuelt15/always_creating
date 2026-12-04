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

// El índice del modelo se declara con expireAfterSeconds 0. Cualquier otro valor deja los
// documentos sin caducar (o caduca antes de tiempo), así que no basta con que exista.
export function indiceTtlValido(indices = []) {
  return (
    indices.find(
      (indice) => indice.key?.vencimiento === 1 && indice.expireAfterSeconds === 0,
    ) || null
  )
}

export async function conservarMensajes({ ContactMessage, escribir = false, log = console.log } = {}) {
  const pendientes = await ContactMessage.find(
    { vencimiento: null },
    { createdAt: 1 },
  ).lean()
  const plan = planRellenoVencimiento(pendientes)

  log(`Mensajes sin vencimiento: ${pendientes.length}`)
  log(`Con fecha válida para rellenar: ${plan.length}`)

  if (!escribir) {
    log('Simulación. Ejecuta con --aplicar para escribir.')
    return { aplicado: false, ttl: null, plan, restantes: pendientes.length }
  } else {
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
        plan.map(({ id, vencimiento }) => ({
          updateOne: {
            filter: { _id: id, vencimiento: null },
            update: { $set: { vencimiento } },
          },
        })),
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
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10_000,
      // La simulación no debe escribir nada, ni siquiera índices: Mongoose los crea al
      // conectar si autoIndex está activo. Con --aplicar se piden de forma explícita.
      autoIndex: false,
    })
    const resultado = await conservarMensajes({
      ContactMessage: ModeloContacto,
      escribir: aplicar,
    })
    if (aplicar && (!resultado.ttl || resultado.restantes > 0)) process.exitCode = 1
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
