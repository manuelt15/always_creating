// Conservación de los mensajes de contacto: rellena el vencimiento de los mensajes
// anteriores al índice TTL y crea el índice si falta.
//
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs            (simulación)
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs --aplicar  (escribe)
//
// No imprime direcciones ni contenido: solo cuántos documentos toca.
import mongoose from 'mongoose'
import ContactMessage from '../lib/models/ContactMessage.js'
import { planRellenoVencimiento } from '../lib/conservacion-mensajes.js'

const aplicar = process.argv.includes('--aplicar')

if (!process.env.MONGODB_URI) {
  console.error('Falta MONGODB_URI. Pásala con --env-file=.env.local')
  process.exit(1)
}

try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })

  const pendientes = await ContactMessage.find(
    { vencimiento: null },
    { createdAt: 1 },
  ).lean()
  const plan = planRellenoVencimiento(pendientes)

  console.log(`Mensajes sin vencimiento: ${pendientes.length}`)
  console.log(`Con fecha válida para rellenar: ${plan.length}`)

  if (!aplicar) {
    console.log('Simulación. Ejecuta con --aplicar para escribir.')
  } else {
    if (plan.length > 0) {
      const resultado = await ContactMessage.bulkWrite(
        plan.map(({ id, vencimiento }) => ({
          updateOne: {
            filter: { _id: id, vencimiento: null },
            update: { $set: { vencimiento } },
          },
        })),
      )
      console.log(`Actualizados: ${resultado.modifiedCount}`)
    }

    await ContactMessage.createIndexes()
    const indices = await ContactMessage.collection.indexes()
    const ttl = indices.find(
      (indice) => indice.key?.vencimiento === 1 && indice.expireAfterSeconds !== undefined,
    )
    console.log(ttl ? `Índice TTL: ${ttl.name}` : 'Índice TTL: no se ha podido crear')

    const restantes = await ContactMessage.countDocuments({ vencimiento: null })
    console.log(`Sin vencimiento tras el relleno: ${restantes}`)
    if (!ttl || restantes > 0) process.exitCode = 1
  }
} catch (err) {
  console.error('Conservación:', err.message)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
