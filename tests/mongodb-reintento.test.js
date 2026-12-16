// Hallazgo 003: si la primera conexión a Mongo falla, la promesa rechazada no debe
// quedarse guardada: la siguiente llamada a connectDB() reintenta. Se sustituye
// mongoose.connect por un doble; no se conecta a ningún Mongo real.
import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/prueba'

let n = 0
async function cargarModulo() {
  delete global.mongoose
  n += 1
  // Ruta relativa: el alias `@/lib/mongodb` apunta al doble, aquí se prueba el real.
  return import(`../lib/mongodb.js?carga=${n}`)
}

beforeEach(() => {
  mock.restoreAll()
  delete global.mongoose
})

test('tras un connect rechazado, la siguiente llamada reintenta y conecta', async () => {
  const conexion = { nombre: 'conexion-ok' }
  let llamadas = 0
  mock.method(mongoose, 'connect', async () => {
    llamadas += 1
    if (llamadas === 1) throw new Error('fallo pasajero')
    return conexion
  })
  const { connectDB } = await cargarModulo()

  await assert.rejects(connectDB(), /fallo pasajero/)
  assert.equal(await connectDB(), conexion)
  assert.equal(llamadas, 2)
})

test('llamadas concurrentes comparten el mismo rechazo y una sola conexión', async () => {
  const conexion = { nombre: 'conexion-ok' }
  let llamadas = 0
  mock.method(mongoose, 'connect', async () => {
    llamadas += 1
    const esta = llamadas
    await new Promise((r) => setImmediate(r))
    if (esta === 1) throw new Error('fallo pasajero')
    return conexion
  })
  const { connectDB } = await cargarModulo()

  const resultados = await Promise.allSettled([connectDB(), connectDB(), connectDB()])
  assert.deepEqual(
    resultados.map((r) => r.status),
    ['rejected', 'rejected', 'rejected'],
  )
  assert.equal(llamadas, 1)
  assert.equal(await connectDB(), conexion)
  assert.equal(llamadas, 2)
})
