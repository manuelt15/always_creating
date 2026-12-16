import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  aplicar,
  conservarMensajes,
  indiceTtlValido,
  OPCIONES_CONEXION,
} from '../scripts/conservacion-mensajes.mjs'

// Las pruebas fijan «ahora» para no depender del reloj: ningún mensaje de abajo está vencido.
const AHORA = new Date('2026-12-06T00:00:00Z')

// Evalúa un filtro de Mongo contra un documento, con los operadores que usa el script:
// igualdad (null casa con ausente), $or, $exists, $ne y $lte. Lo que no entiende, lanza: un doble
// que ignora el filtro dejaría pasar cualquier consulta.
const comoNumero = (valor) => (valor instanceof Date ? valor.getTime() : valor)

function casa(doc, filtro) {
  return Object.entries(filtro).every(([campo, condicion]) => {
    if (campo === '$or') return condicion.some((rama) => casa(doc, rama))
    const real = doc[campo]
    if (condicion !== null && typeof condicion === 'object' && !(condicion instanceof Date)) {
      return Object.entries(condicion).every(([operador, esperado]) => {
        if (operador === '$exists') return (real !== undefined) === esperado
        if (operador === '$in') return esperado.includes(real)
        if (operador === '$ne') return esperado === null ? real != null : real !== esperado
        // $lte compara fechas como Mongo; un campo ausente o null no casa (null no es <= fecha).
        if (operador === '$lte') return real != null && comoNumero(real) <= comoNumero(esperado)
        throw new Error(`El doble no soporta ${operador}`)
      })
    }
    if (condicion === null) return real === null || real === undefined
    return real === condicion
  })
}

// Simula la fase de simulación previa que exige --aplicar.
async function simular(modelo) {
  return conservarMensajes({ ContactMessage: modelo, escribir: false, log: () => {}, ahora: AHORA })
}
async function aplicarConSimulacion(modelo, extra = {}) {
  const simulacionPrevia = await simular(modelo)
  return conservarMensajes({
    ContactMessage: modelo,
    escribir: true,
    simulacionPrevia,
    log: () => {},
    ahora: AHORA,
    ...extra,
  })
}

function modeloFalso({ mensajes, indicesIniciales = [], expira = 0, creaIndice = true, modificados = null } = {}) {
  const registro = {
    eventos: [],
    indices: [...indicesIniciales],
    ops: [],
    restantes: 0,
    filtros: [],
    devueltos: null,
  }
  const docs = mensajes ?? [
    { _id: 'antiguo', createdAt: new Date('2026-05-10T14:48:00.379Z') },
    { _id: 'sin-fecha' },
  ]

  return {
    registro,
    find(filtro = {}) {
      const devueltos = docs.filter((doc) => casa(doc, filtro))
      registro.filtros.push(filtro)
      registro.devueltos = devueltos.map((doc) => doc._id)
      return { lean: async () => devueltos }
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
      for (const { updateOne } of ops) {
        const doc = docs.find((d) => d._id === updateOne.filter._id)
        if (doc && updateOne.update.$set.vencimiento) doc.vencimiento = updateOne.update.$set.vencimiento
      }
      return { modifiedCount: modificados ?? ops.length }
    },
    async countDocuments(filtro = {}) {
      registro.conteos = (registro.conteos || 0) + 1
      return docs.filter((doc) => casa(doc, filtro)).length
    },
  }
}

test('sin --aplicar el script es una simulación y no escribe', async () => {
  assert.equal(aplicar, false)
  const modelo = modeloFalso()
  const resultado = await simular(modelo)
  assert.equal(resultado.aplicado, false)
  assert.deepEqual(modelo.registro.eventos, [])
  assert.equal(modelo.registro.ops.length, 0)
})

test('crea y verifica el índice TTL antes del bulkWrite', async () => {
  const modelo = modeloFalso()
  const resultado = await aplicarConSimulacion(modelo)
  assert.ok(resultado.ttl, 'el índice tiene que existir antes de rellenar')
  assert.equal(resultado.ttl.name, 'vencimiento_1')
  assert.deepEqual(modelo.registro.eventos, ['indice', 'bulkWrite'])
})

test('el bulkWrite no pisa un vencimiento ya puesto', async () => {
  const modelo = modeloFalso()
  await aplicarConSimulacion(modelo)
  assert.deepEqual(modelo.registro.ops[0].updateOne.filter, {
    _id: 'antiguo',
    vencimiento: null,
  })
  assert.ok(modelo.registro.ops[0].updateOne.update.$set.vencimiento instanceof Date)
})

test('con el índice TTL ya creado, --aplicar no llama a createIndexes y lo usa', async () => {
  const modelo = modeloFalso({
    indicesIniciales: [{ key: { vencimiento: 1 }, name: 'vencimiento_1', expireAfterSeconds: 0 }],
  })
  const lineas = []
  const resultado = await aplicarConSimulacion(modelo, { log: (l) => lineas.push(l) })
  assert.ok(!modelo.registro.eventos.includes('indice'), 'createIndexes no debe llamarse')
  assert.equal(resultado.ttl.name, 'vencimiento_1')
  assert.deepEqual(modelo.registro.eventos, ['bulkWrite'])
  assert.ok(!lineas.some((l) => l.includes('Se va a crear el índice TTL')))
})

test('sin el índice TTL, --aplicar lo crea una vez y lo dice en la salida antes de crearlo', async () => {
  const modelo = modeloFalso()
  const lineas = []
  const log = (l) => {
    lineas.push(l)
    modelo.registro.eventos.push(`log:${l.startsWith('Se va a crear el índice TTL') ? 'aviso' : 'otro'}`)
  }
  const resultado = await aplicarConSimulacion(modelo, { log })
  assert.equal(modelo.registro.eventos.filter((e) => e === 'indice').length, 1)
  assert.equal(resultado.ttl.name, 'vencimiento_1')
  const aviso = lineas.find((l) => l.startsWith('Se va a crear el índice TTL'))
  assert.ok(aviso, 'la salida avisa de que se crea el índice')
  assert.match(aviso, /vencidos al crearse: 0/)
  assert.ok(modelo.registro.eventos.indexOf('log:aviso') < modelo.registro.eventos.indexOf('indice'), 'el aviso va antes de crearlo')
})

test('con el plan vacío y sin índice, se crea igual y se dice', async () => {
  const modelo = modeloFalso({ mensajes: [] })
  const lineas = []
  const resultado = await aplicarConSimulacion(modelo, { log: (l) => lineas.push(l) })
  assert.equal(modelo.registro.eventos.filter((e) => e === 'indice').length, 1)
  assert.ok(resultado.ttl)
  assert.ok(lineas.some((l) => l.startsWith('Se va a crear el índice TTL')))
})

test('si el índice no se crea, no rellena nada', async () => {
  const modelo = modeloFalso({ creaIndice: false })
  const resultado = await aplicarConSimulacion(modelo)
  assert.equal(resultado.ttl, null)
  assert.deepEqual(modelo.registro.eventos, ['indice'])
  assert.equal(modelo.registro.ops.length, 0)
})

test('un índice TTL distinto de expireAfterSeconds 0 no vale', async () => {
  const modelo = modeloFalso({ expira: 3600 })
  const resultado = await aplicarConSimulacion(modelo)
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

test('con --aplicar escribe el tokenHash y vacía el token en claro; sin --aplicar no escribe', async () => {
  const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const creado = new Date('2026-12-05T10:00:00Z')
  const mensajes = [
    {
      _id: 'viejo',
      createdAt: creado,
      confirmado: false,
      vencimiento: new Date('2027-12-05T10:00:00Z'),
      token: TOKEN,
    },
  ]
  const simulado = modeloFalso({ mensajes })
  const sim = await simular(simulado)
  assert.equal(sim.plan[0].tokenHash.length, 64, 'la simulación calcula el hash')
  assert.equal(simulado.registro.ops.length, 0)

  const modelo = modeloFalso({ mensajes })
  await aplicarConSimulacion(modelo)
  const { filter, update } = modelo.registro.ops[0].updateOne
  assert.equal(update.$set.tokenHash.length, 64)
  assert.deepEqual(update.$unset, { token: 1 })
  // El vencimiento largo se corrige a 7 días solo si el mensaje sigue sin confirmar.
  assert.equal(update.$set.vencimiento.getTime(), creado.getTime() + 7 * 24 * 60 * 60 * 1000)
  assert.equal(filter.confirmado, false)
  assert.deepEqual(filter.vencimiento, new Date('2027-12-05T10:00:00Z'))
})

// --- La consulta del script: qué documentos devuelve --------------------------------

test('la consulta devuelve los sin vencimiento, los sin confirmar y los del token en claro; nada más', async () => {
  const mensajes = [
    { _id: 'sin-vencimiento', createdAt: new Date('2026-12-01T00:00:00Z'), confirmado: true },
    { _id: 'vencimiento-null', createdAt: new Date('2026-12-01T00:00:00Z'), confirmado: true, vencimiento: null },
    { _id: 'sin-confirmar', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: false, vencimiento: new Date('2026-12-12T00:00:00Z'), tokenHash: 'h' },
    { _id: 'token-en-claro', createdAt: new Date('2026-12-01T00:00:00Z'), confirmado: true, vencimiento: new Date('2027-12-01T00:00:00Z'), token: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    // Fuera de la consulta: confirmados, con vencimiento y sin token en claro.
    { _id: 'limpio', createdAt: new Date('2026-12-01T00:00:00Z'), confirmado: true, vencimiento: new Date('2027-12-01T00:00:00Z'), tokenHash: 'h' },
    { _id: 'token-null', createdAt: new Date('2026-12-01T00:00:00Z'), confirmado: true, vencimiento: new Date('2027-12-01T00:00:00Z'), tokenHash: 'h', token: null },
  ]
  const modelo = modeloFalso({ mensajes })
  await simular(modelo)
  assert.deepEqual(modelo.registro.devueltos, [
    'sin-vencimiento',
    'vencimiento-null',
    'sin-confirmar',
    'token-en-claro',
  ])
})

test('un mensaje con tokenHash y token a la vez se limpia con --aplicar sin tocar el vencimiento', async () => {
  const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const creado = new Date('2026-12-05T10:00:00Z')
  const vence = new Date(creado.getTime() + 7 * 24 * 60 * 60 * 1000)
  const modelo = modeloFalso({
    mensajes: [
      { _id: 'a-medias', createdAt: creado, confirmado: false, vencimiento: vence, tokenHash: createHash('sha256').update(TOKEN).digest('hex'), token: TOKEN },
    ],
  })
  const sim = await simular(modelo)
  assert.equal(sim.plan.length, 1)
  assert.equal(modelo.registro.ops.length, 0, 'la simulación no escribe')
  await aplicarConSimulacion(modelo)
  const { filter, update } = modelo.registro.ops[0].updateOne
  assert.deepEqual(update.$unset, { token: 1 })
  assert.equal(update.$set.vencimiento, undefined)
  assert.equal(update.$set.tokenHash, undefined)
  assert.equal(filter._id, 'a-medias')
})

// --- Conexión: la simulación no escribe esquema --------------------------------------

test('la conexión desactiva autoIndex y autoCreate: Mongoose no crea ni índices ni colecciones', () => {
  assert.equal(OPCIONES_CONEXION.autoIndex, false)
  assert.equal(OPCIONES_CONEXION.autoCreate, false)
})

// --- --aplicar exige simulación previa y ningún mensaje ya vencido -------------------

test('--aplicar sin simulación previa en la misma ejecución se niega y no toca nada', async () => {
  const modelo = modeloFalso()
  const lineas = []
  const resultado = await conservarMensajes({
    ContactMessage: modelo,
    escribir: true,
    log: (linea) => lineas.push(linea),
    ahora: AHORA,
  })
  assert.equal(resultado.aplicado, false)
  assert.equal(resultado.error, 'sin-simulacion')
  assert.deepEqual(modelo.registro.eventos, [])
  assert.equal(modelo.registro.ops.length, 0)
  assert.match(lineas.join('\n'), /simulaci/i)
})

test('una simulación ya aplicada no vale como simulación previa', async () => {
  const modelo = modeloFalso()
  const aplicada = await aplicarConSimulacion(modelo)
  assert.equal(aplicada.aplicado, true)
  const otro = modeloFalso()
  const resultado = await conservarMensajes({
    ContactMessage: otro,
    escribir: true,
    simulacionPrevia: aplicada,
    log: () => {},
    ahora: AHORA,
  })
  assert.equal(resultado.error, 'sin-simulacion')
  assert.deepEqual(otro.registro.eventos, [])
})

test('si el plan trae mensajes ya vencidos, --aplicar cuenta, lo dice y no toca nada', async () => {
  const mensajes = [
    // Sin confirmar de hace 20 días: su vencimiento corregido (7 días) ya pasó.
    { _id: 'vencido-1', createdAt: new Date('2026-11-16T00:00:00Z'), confirmado: false },
    { _id: 'vencido-2', createdAt: new Date('2026-11-10T00:00:00Z'), confirmado: false },
    { _id: 'vigente', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: false },
  ]
  const modelo = modeloFalso({ mensajes })
  const lineas = []
  const sim = await conservarMensajes({ ContactMessage: modelo, escribir: false, log: () => {}, ahora: AHORA })
  assert.equal(sim.vencidos, 2)
  const resultado = await conservarMensajes({
    ContactMessage: modelo,
    escribir: true,
    simulacionPrevia: sim,
    log: (linea) => lineas.push(linea),
    ahora: AHORA,
  })
  assert.equal(resultado.aplicado, false)
  assert.equal(resultado.error, 'vencidos')
  assert.equal(resultado.vencidos, 2)
  assert.deepEqual(modelo.registro.eventos, [], 'ni índice ni escritura')
  assert.equal(modelo.registro.ops.length, 0)
  assert.match(lineas.join('\n'), /Hay 2 mensajes ya vencidos/)
})

test('un vencimiento que cae justo en este instante cuenta como vencido', async () => {
  // Sin confirmar, creado exactamente 7 días antes de «ahora»: vence en el mismo instante.
  const creado = new Date(AHORA.getTime() - 7 * 24 * 60 * 60 * 1000)
  const modelo = modeloFalso({ mensajes: [{ _id: 'justo', createdAt: creado, confirmado: false }] })
  const sim = await simular(modelo)
  assert.equal(sim.vencidos, 1)
  // Un milisegundo después de «ahora» ya no.
  const vigente = modeloFalso({ mensajes: [{ _id: 'casi', createdAt: new Date(creado.getTime() + 1), confirmado: false }] })
  assert.equal((await simular(vigente)).vencidos, 0)
})

// --- Vencidos ya guardados: el TTL los borraría al instante ---------------------------

test('sin índice TTL, con el plan vacío y un vencido ya guardado, --aplicar no crea el índice ni escribe', async () => {
  const mensajes = [
    // Confirmado, con su vencimiento de 12 meses ya pasado y sin token en claro: no entra
    // en la consulta del plan (tiene vencimiento y no hay token), pero el TTL lo borraría
    // al instante en cuanto se creara el índice.
    {
      _id: 'vencido-guardado',
      createdAt: new Date('2024-12-01T00:00:00Z'),
      confirmado: true,
      vencimiento: new Date('2025-12-01T00:00:00Z'),
      tokenHash: 'h',
    },
  ]
  const modelo = modeloFalso({ mensajes })
  const lineas = []
  const sim = await conservarMensajes({
    ContactMessage: modelo,
    escribir: false,
    log: (l) => lineas.push(l),
    ahora: AHORA,
  })
  assert.equal(sim.plan.length, 0, 'el vencido ya guardado no entra en el plan')
  assert.equal(sim.vencidosGuardados, 1, 'la simulación cuenta los vencidos ya guardados')
  assert.match(lineas.join('\n'), /ya vencidos guardados en la colección: 1/)

  const resultado = await conservarMensajes({
    ContactMessage: modelo,
    escribir: true,
    simulacionPrevia: sim,
    log: (l) => lineas.push(l),
    ahora: AHORA,
  })
  assert.equal(resultado.aplicado, false)
  assert.equal(resultado.error, 'vencidos-guardados')
  assert.equal(resultado.vencidosGuardados, 1)
  assert.ok(!modelo.registro.eventos.includes('indice'), 'createIndexes no debe llamarse')
  assert.deepEqual(modelo.registro.eventos, [], 'ni índice ni escritura')
  assert.equal(modelo.registro.ops.length, 0)
  assert.match(lineas.join('\n'), /No se crea el índice/)
})

test('con el índice TTL ya creado, un vencido guardado no bloquea el --aplicar', async () => {
  const modelo = modeloFalso({
    indicesIniciales: [{ key: { vencimiento: 1 }, name: 'vencimiento_1', expireAfterSeconds: 0 }],
    mensajes: [
      {
        _id: 'vencido-guardado',
        createdAt: new Date('2024-12-01T00:00:00Z'),
        confirmado: true,
        vencimiento: new Date('2025-12-01T00:00:00Z'),
        tokenHash: 'h',
      },
      { _id: 'sin-vencimiento', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: true },
    ],
  })
  const sim = await simular(modelo)
  assert.equal(sim.vencidosGuardados, 1, 'la simulación lo cuenta igual')
  const resultado = await aplicarConSimulacion(modelo)
  assert.equal(resultado.aplicado, true)
  assert.equal(resultado.error, undefined, 'con el TTL ya creado el comportamiento no cambia')
  assert.ok(!modelo.registro.eventos.includes('indice'))
  assert.equal(modelo.registro.ops.length, 1)
})

// --- Plan fijo: --aplicar escribe el de la simulación, no uno recalculado ------------

test('plan fijo: un mensaje que aparece tras la simulación no se escribe y se dice que quedó fuera', async () => {
  const mensajes = [
    { _id: 'a', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: true },
    { _id: 'b', createdAt: new Date('2026-12-05T01:00:00Z'), confirmado: true },
  ]
  const modelo = modeloFalso({ mensajes })
  const lineas = []
  const sim = await simular(modelo)
  assert.equal(sim.plan.length, 2)
  // Entre la simulación y el --aplicar entra un mensaje nuevo, sin vencimiento.
  mensajes.push({ _id: 'nuevo', createdAt: new Date('2026-12-05T02:00:00Z'), confirmado: true })
  const resultado = await conservarMensajes({
    ContactMessage: modelo,
    escribir: true,
    simulacionPrevia: sim,
    log: (l) => lineas.push(l),
    ahora: AHORA,
  })
  assert.equal(resultado.aplicado, true)
  assert.deepEqual(modelo.registro.ops.map((op) => op.updateOne.filter._id), ['a', 'b'])
  assert.equal(resultado.fuera, 1)
  assert.match(lineas.join('\n'), /1 mensajes sin vencimiento no estaban en el plan simulado/)
})

test('plan fijo: --aplicar no lee los mensajes completos otra vez, solo los _id del plan', async () => {
  const modelo = modeloFalso()
  await aplicarConSimulacion(modelo)
  assert.equal(modelo.registro.filtros.length, 2, 'una lectura completa (simulación) y una de verificación')
  assert.deepEqual(modelo.registro.filtros[1], { _id: { $in: ['antiguo'] } })
})

test('plan fijo: si un _id del plan se movió desde la simulación, no se escribe nada', async () => {
  const mensajes = [{ _id: 'a', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: true }]
  const modelo = modeloFalso({ mensajes })
  const sim = await simular(modelo)
  mensajes[0].vencimiento = new Date('2027-12-05T00:00:00Z') // alguien lo rellenó entretanto
  const resultado = await conservarMensajes({
    ContactMessage: modelo, escribir: true, simulacionPrevia: sim, log: () => {}, ahora: AHORA,
  })
  assert.equal(resultado.error, 'plan-movido')
  assert.equal(modelo.registro.ops.length, 0)
  assert.deepEqual(modelo.registro.eventos, [])
})

test('plan fijo: si modifiedCount no cuadra con el plan, lo dice y devuelve error', async () => {
  const modelo = modeloFalso({
    modificados: 1,
    mensajes: [
      { _id: 'a', createdAt: new Date('2026-12-05T00:00:00Z'), confirmado: true },
      { _id: 'b', createdAt: new Date('2026-12-05T01:00:00Z'), confirmado: true },
    ],
  })
  const lineas = []
  const sim = await simular(modelo)
  const resultado = await conservarMensajes({
    ContactMessage: modelo, escribir: true, simulacionPrevia: sim, log: (l) => lineas.push(l), ahora: AHORA,
  })
  assert.equal(resultado.error, 'modificados')
  assert.equal(resultado.modificados, 1)
  assert.match(lineas.join('\n'), /tenía 2 cambios y se han escrito 1/)
})
