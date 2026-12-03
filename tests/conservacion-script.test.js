import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aplicar,
  conservarMensajes,
  indiceTtlValido,
} from '../scripts/conservacion-mensajes.mjs'

function modeloFalso({ mensajes, indicesIniciales = [], expira = 0, creaIndice = true } = {}) {
  const registro = {
    eventos: [],
    indices: [...indicesIniciales],
    ops: [],
    restantes: 0,
  }
  const docs = mensajes ?? [
    { _id: 'antiguo', createdAt: new Date('2026-05-10T14:48:00.379Z') },
    { _id: 'sin-fecha' },
  ]

  return {
    registro,
    find() {
      return { lean: async () => docs }
    },
    async createIndexes() {
      registro.eventos.push('indice')
      if (creaIndice) {
        registro.indices = [
          { key: { vencimiento: 1 }, name: 'vencimiento_1', expireAfterSeconds: expira },
        ]
      }
    },
    collection: {
      async indexes() {
        return registro.indices
      },
    },
    async bulkWrite(ops) {
      registro.eventos.push('bulkWrite')
      registro.ops.push(...ops)
      return { modifiedCount: ops.length }
    },
    async countDocuments() {
      return registro.restantes
    },
  }
}

test('sin --aplicar el script es una simulación y no escribe', async () => {
  assert.equal(aplicar, false)
  const modelo = modeloFalso()
  const resultado = await conservarMensajes({ ContactMessage: modelo, escribir: false, log: () => {} })
  assert.equal(resultado.aplicado, false)
  assert.deepEqual(modelo.registro.eventos, [])
  assert.equal(modelo.registro.ops.length, 0)
})

test('crea y verifica el índice TTL antes del bulkWrite', async () => {
  const modelo = modeloFalso()
  const resultado = await conservarMensajes({ ContactMessage: modelo, escribir: true, log: () => {} })
  assert.ok(resultado.ttl, 'el índice tiene que existir antes de rellenar')
  assert.equal(resultado.ttl.name, 'vencimiento_1')
  assert.deepEqual(modelo.registro.eventos, ['indice', 'bulkWrite'])
})

test('el bulkWrite no pisa un vencimiento ya puesto', async () => {
  const modelo = modeloFalso()
  await conservarMensajes({ ContactMessage: modelo, escribir: true, log: () => {} })
  assert.deepEqual(modelo.registro.ops[0].updateOne.filter, {
    _id: 'antiguo',
    vencimiento: null,
  })
  assert.ok(modelo.registro.ops[0].updateOne.update.$set.vencimiento instanceof Date)
})

test('si el índice no se crea, no rellena nada', async () => {
  const modelo = modeloFalso({ creaIndice: false })
  const resultado = await conservarMensajes({ ContactMessage: modelo, escribir: true, log: () => {} })
  assert.equal(resultado.ttl, null)
  assert.deepEqual(modelo.registro.eventos, ['indice'])
  assert.equal(modelo.registro.ops.length, 0)
})

test('un índice TTL distinto de expireAfterSeconds 0 no vale', async () => {
  const modelo = modeloFalso({ expira: 3600 })
  const resultado = await conservarMensajes({ ContactMessage: modelo, escribir: true, log: () => {} })
  assert.equal(resultado.ttl, null)
  assert.deepEqual(modelo.registro.eventos, ['indice'])
  assert.equal(modelo.registro.ops.length, 0)
})

test('indiceTtlValido exige clave de vencimiento y expireAfterSeconds 0', () => {
  assert.ok(indiceTtlValido([{ key: { vencimiento: 1 }, expireAfterSeconds: 0 }]))
  assert.equal(indiceTtlValido([{ key: { vencimiento: 1 }, expireAfterSeconds: 60 }]), null)
  assert.equal(indiceTtlValido([{ key: { otro: 1 }, expireAfterSeconds: 0 }]), null)
  assert.equal(indiceTtlValido([]), null)
})
