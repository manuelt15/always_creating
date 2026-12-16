// Hallazgo 002, ronda 2: solo el dueño del reclamo vigente puede cerrar o revertir la entrega,
// y cada correo se marca por separado. Aquí la ruta usa la entrega REAL (entrega.js) con el
// envío sustituido, para controlar cuándo y cómo responde cada correo de cada intento.
// Modelo en modo vivo y hora con mock.timers.
const { test, beforeEach, afterEach, mock } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { POST } = await import('../app/api/contact/confirm/route.js')
const { reiniciarLimites } = await import('../lib/rate-limit.js')
const { NOTIFY_EMAIL } = await import('./dobles/resend.mjs')
const { reiniciar, estado } = await import('./dobles/estado.mjs')
const { createHash } = await import('node:crypto')

const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const HASH = createHash('sha256').update(TOKEN).digest('hex')
const MIN_MS = 60 * 1000
const DIA_MS = 24 * 60 * MIN_MS

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
  mock.timers.enable({ apis: ['Date'], now: Date.now() })
  estado.modeloVivo = true
})

afterEach(() => {
  mock.timers.reset()
})

function mensajeNuevo() {
  estado.doc = {
    _id: 'm1',
    tokenHash: HASH,
    token: null,
    confirmado: false,
    confirmadoEn: null,
    createdAt: new Date(Date.now() - DIA_MS),
    vencimiento: new Date(Date.now() + 6 * DIA_MS),
    name: 'Ana',
    email: 'ana@example.com',
    message: 'Hola',
    kind: 'comment',
    about: 'campo-dither',
  }
  return estado.doc
}

const envio = () =>
  new Request('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: TOKEN }).toString(),
  })
const estadoDe = (respuesta) => new URL(respuesta.headers.get('location')).searchParams.get('estado')
const pasaElPlazo = () => mock.timers.tick(30 * MIN_MS)
const doceMeses = (creado) => {
  const f = new Date(creado)
  f.setUTCMonth(f.getUTCMonth() + 12)
  return f.toISOString()
}

// Envíos que se quedan esperando hasta que la prueba los resuelva, uno a uno.
function enviosEnEspera() {
  const pendientes = []
  estado.respuestaEnvio = (pedido) =>
    new Promise((resolver) => pendientes.push({ pedido, resolver }))
  return pendientes
}
const todoOk = async () => ({ ok: true, id: 'x' })

async function hasta(condicion, texto) {
  for (let i = 0; i < 100 && !condicion(); i += 1) {
    await new Promise((resolver) => setImmediate(resolver))
  }
  assert.ok(condicion(), texto)
}

// --- Dueño del reclamo --------------------------------------------------------------

test('un intento A que falla tarde no revierte el mensaje que B ya entregó', async () => {
  const doc = mensajeNuevo()
  const creado = doc.createdAt
  const deA = enviosEnEspera()
  const a = POST(envio()) // A reclama y se cuelga en los correos
  await hasta(() => deA.length === 2, 'A llegó a enviar')

  pasaElPlazo()
  estado.respuestaEnvio = todoOk
  assert.equal(estadoDe(await POST(envio())), 'ok') // B reclama y entrega
  const entregadoPorB = estado.doc.entregadoEn
  assert.ok(entregadoPorB instanceof Date)

  mock.timers.tick(MIN_MS)
  for (const { resolver } of deA) resolver({ ok: false, error: new Error('tarde') })
  const respuestaA = await a

  assert.equal(estado.doc.confirmado, true, 'el mensaje de B sigue confirmado')
  assert.equal(estado.doc.entregadoEn.getTime(), entregadoPorB.getTime())
  assert.equal(estado.doc.vencimiento.toISOString(), doceMeses(creado), 'sigue a 12 meses, no a 7 días')
  assert.notEqual(estadoDe(respuestaA), 'ok')
})

test('un intento A que termina bien tarde no pisa el estado de B', async () => {
  mensajeNuevo()
  const deA = enviosEnEspera()
  const a = POST(envio())
  await hasta(() => deA.length === 2, 'A llegó a enviar')

  pasaElPlazo()
  const deB = enviosEnEspera() // B reclama y también queda en vuelo
  const b = POST(envio())
  await hasta(() => deB.length === 2, 'B llegó a enviar')
  const reclamoDeB = estado.doc.entregaReclamadaEn

  mock.timers.tick(MIN_MS)
  for (const { resolver } of deA) resolver({ ok: true, id: 'a' })
  await a
  assert.equal(estado.doc.entregadoEn ?? null, null, 'A no cierra la entrega de B')
  assert.equal(estado.doc.entregaReclamadaEn.getTime(), reclamoDeB.getTime(), 'el reclamo sigue siendo de B')

  for (const { resolver } of deB) resolver({ ok: true, id: 'b' })
  assert.equal(estadoDe(await b), 'ok')
  assert.ok(estado.doc.entregadoEn instanceof Date, 'B sí cierra la suya')
})

test('un intento A que termina bien después de que B cerró no cambia entregadoEn', async () => {
  mensajeNuevo()
  const deA = enviosEnEspera()
  const a = POST(envio())
  await hasta(() => deA.length === 2, 'A llegó a enviar')

  pasaElPlazo()
  estado.respuestaEnvio = todoOk
  await POST(envio())
  const entregadoPorB = estado.doc.entregadoEn.getTime()

  mock.timers.tick(10 * MIN_MS)
  for (const { resolver } of deA) resolver({ ok: true, id: 'a' })
  await a
  assert.equal(estado.doc.entregadoEn.getTime(), entregadoPorB)
})

test('si pierde el reclamo, A que falla tarde no dice «error» a quien ya está entregado', async () => {
  mensajeNuevo()
  const deA = enviosEnEspera()
  const a = POST(envio())
  await hasta(() => deA.length === 2, 'A llegó a enviar')
  pasaElPlazo()
  estado.respuestaEnvio = todoOk
  await POST(envio())
  for (const { resolver } of deA) resolver({ ok: false, error: new Error('tarde') })
  assert.equal(estadoDe(await a), 'usado')
})

test('si la base tarda en escribir el reclamo, el dueño sigue marcando y cerrando', async () => {
  // El reclamo es un viaje a la base: cuando vuelve, el reloj ya no marca la hora con la que se
  // guardó entregaReclamadaEn. El filtro del dueño tiene que llevar ESE valor, no la hora del
  // momento de escribir: si no casa con nada, la entrega se queda sin marcar y sin cerrar y
  // nadie se entera (la página dice «ok»).
  mensajeNuevo()
  estado.trasActualizarAtomico = () => mock.timers.tick(2 * MIN_MS)

  assert.equal(estadoDe(await POST(envio())), 'ok')
  assert.ok(estado.doc.copiaEnviadaEn instanceof Date, 'la copia queda marcada')
  assert.ok(estado.doc.avisoEnviadoEn instanceof Date, 'el aviso queda marcado')
  assert.ok(estado.doc.entregadoEn instanceof Date, 'la entrega queda cerrada')
})

// --- Cada correo se marca por separado ----------------------------------------------

const alUsuario = (e) => e.to === 'ana@example.com'
const alAviso = (e) => e.to === NOTIFY_EMAIL

test('si falla solo el aviso, el reintento no reenvía la copia', async () => {
  mensajeNuevo()
  estado.respuestaEnvio = async (pedido) =>
    alAviso(pedido) ? { ok: false, error: new Error('rechazado') } : { ok: true, id: 'x' }
  assert.equal(estadoDe(await POST(envio())), 'error')
  assert.equal(estado.envios.length, 2)
  assert.ok(estado.doc.copiaEnviadaEn instanceof Date, 'la copia queda marcada')
  assert.equal(estado.doc.avisoEnviadoEn ?? null, null)

  estado.respuestaEnvio = todoOk
  assert.equal(estadoDe(await POST(envio())), 'ok')
  assert.equal(estado.envios.length, 3, 'solo se envía el que faltaba')
  assert.ok(alAviso(estado.envios[2]))
  assert.ok(estado.doc.avisoEnviadoEn instanceof Date)
  assert.ok(estado.doc.entregadoEn instanceof Date)
})

test('si falla solo la copia, el reintento no reenvía el aviso', async () => {
  mensajeNuevo()
  estado.respuestaEnvio = async (pedido) =>
    alUsuario(pedido) ? { ok: false, error: new Error('rechazado') } : { ok: true, id: 'x' }
  assert.equal(estadoDe(await POST(envio())), 'error')
  assert.ok(estado.doc.avisoEnviadoEn instanceof Date)

  estado.respuestaEnvio = todoOk
  assert.equal(estadoDe(await POST(envio())), 'ok')
  assert.equal(estado.envios.length, 3)
  assert.ok(alUsuario(estado.envios[2]))
})

test('un envío marcado por un intento que perdió el reclamo no se marca en el mensaje de B', async () => {
  mensajeNuevo()
  const deA = enviosEnEspera()
  const a = POST(envio())
  await hasta(() => deA.length === 2, 'A llegó a enviar')
  pasaElPlazo()
  const deB = enviosEnEspera()
  const b = POST(envio())
  await hasta(() => deB.length === 2, 'B llegó a enviar')

  for (const { resolver } of deA) resolver({ ok: true })
  await a
  assert.equal(estado.doc.copiaEnviadaEn ?? null, null, 'A ya no es dueño: no marca')
  assert.equal(estado.doc.avisoEnviadoEn ?? null, null)
  for (const { resolver } of deB) resolver({ ok: true })
  await b
})

// --- Idempotencia del proveedor -----------------------------------------------------

test('cada correo lleva una clave de idempotencia estable por mensaje y destinatario', async () => {
  mensajeNuevo()
  estado.respuestaEnvio = async (pedido) =>
    alAviso(pedido) ? { ok: false, error: new Error('rechazado') } : { ok: true, id: 'x' }
  await POST(envio())
  estado.respuestaEnvio = todoOk
  await POST(envio())

  const claves = estado.enviosOpciones.map((o) => o?.idempotencyKey)
  assert.equal(claves.length, 3)
  assert.ok(claves.every((c) => typeof c === 'string' && c.length > 0 && c.length <= 256))
  assert.ok(claves[0].includes('m1'), 'la clave lleva el id del mensaje')
  assert.notEqual(claves[0], claves[1], 'copia y aviso no comparten clave')
  assert.equal(claves[1], claves[2], 'el reenvío del aviso lleva la misma clave')
})

// --- Duplicado residual declarado ---------------------------------------------------

test('si salen los dos correos y falla el marcado, el reintento reenvía con las mismas claves', async () => {
  mensajeNuevo()
  // Ninguna escritura posterior al reclamo llega a la base: ni las marcas ni el cierre.
  estado.falloActualizacion = () => true
  estado.respuestaEnvio = todoOk
  assert.equal(estadoDe(await POST(envio())), 'error')
  assert.equal(estado.envios.length, 2)
  assert.equal(estado.doc.confirmado, true)
  assert.equal(estado.doc.entregadoEn ?? null, null)

  estado.falloActualizacion = null
  pasaElPlazo()
  assert.equal(estadoDe(await POST(envio())), 'ok')
  // Duplicado posible, acotado por la ventana de idempotencia de Resend: misma clave.
  assert.equal(estado.envios.length, 4)
  const claves = estado.enviosOpciones.map((o) => o?.idempotencyKey)
  assert.equal(typeof claves[0], 'string')
  assert.equal(claves[0], claves[2])
  assert.equal(claves[1], claves[3])
})

// --- Mensajes anteriores ------------------------------------------------------------

test('un mensaje confirmado antes del cambio (sin campos nuevos) no se reenvía', async () => {
  const doc = mensajeNuevo()
  Object.assign(doc, { confirmado: true, confirmadoEn: new Date(Date.now() - DIA_MS) })
  estado.respuestaEnvio = todoOk
  pasaElPlazo()
  assert.equal(estadoDe(await POST(envio())), 'usado')
  assert.equal(estado.envios.length, 0)
})
