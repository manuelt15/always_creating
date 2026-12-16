// Hallazgo 002: un corte entre «confirmar» y «entregar» no puede dejar el mensaje perdido.
// El modelo va en modo vivo (los updates modifican la fila de verdad) y la hora se controla
// con mock.timers, para probar el plazo del reclamo sin esperar ni conocer los nombres de
// los campos: se mira solo lo que hace la ruta.
process.env.AC_ESPIA_ENTREGA = '1'

const { test, beforeEach, afterEach, mock } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { GET, POST } = await import('../app/api/contact/confirm/route.js')
const { reiniciarLimites } = await import('../lib/rate-limit.js')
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
    vencimiento: new Date(Date.now() - DIA_MS + 7 * DIA_MS),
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

const previa = () => new Request(`https://always.test/api/contact/confirm?token=${TOKEN}`)

const estadoDe = (respuesta) => new URL(respuesta.headers.get('location')).searchParams.get('estado')

// Pasa el plazo de reclamo con holgura (el valor exacto es decisión de la ruta).
const pasaElPlazo = () => mock.timers.tick(30 * MIN_MS)

async function hastaQueEntregue(n) {
  for (let i = 0; i < 50 && estado.entregas.length < n; i += 1) {
    await new Promise((resolver) => setImmediate(resolver))
  }
  assert.ok(estado.entregas.length >= n, 'la ruta llegó a intentar la entrega')
}

// --- (a) corte entre confirmar y entregar -------------------------------------------

test('si la entrega lanza tras confirmar, volver a abrir el enlace pasado el plazo entrega el mensaje', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = async () => {
    throw new Error('corte')
  }
  const primera = await POST(envio())
  assert.equal(estadoDe(primera), 'error')
  assert.equal(estado.entregas.length, 1)

  estado.entregaComportamiento = null
  pasaElPlazo()
  const segunda = await POST(envio())
  assert.equal(estadoDe(segunda), 'ok')
  assert.equal(estado.entregas.length, 2)
  assert.equal(estado.entregas[1].doc.email, 'ana@example.com')
})

test('si la entrega no resuelve nunca (la función muere), el enlace entrega el mensaje pasado el plazo', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio()) // nunca termina: la función serverless se corta
  await hastaQueEntregue(1)
  assert.equal(estado.doc.confirmado, true, 'el corte deja el mensaje confirmado sin entregar')

  estado.entregaComportamiento = null
  pasaElPlazo()
  const segunda = await POST(envio())
  assert.equal(estadoDe(segunda), 'ok')
  assert.equal(estado.entregas.length, 2)
})

test('el GET ofrece el botón para un mensaje confirmado sin entregar, pasado el plazo', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio())
  await hastaQueEntregue(1)
  pasaElPlazo()
  const respuesta = await GET(previa())
  assert.equal(estadoDe(respuesta), 'pendiente')
})

test('antes del plazo el reclamo sigue vivo: el segundo clic no entrega otra vez', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio())
  await hastaQueEntregue(1)

  mock.timers.tick(MIN_MS)
  estado.entregaComportamiento = null
  const segunda = await POST(envio())
  assert.equal(estadoDe(segunda), 'usado')
  assert.equal(estado.entregas.length, 1)
})

test('el plazo para reintentar es de 5 minutos: antes sigue vivo el reclamo, después se entrega', async () => {
  // El modelo lo fija en 5 minutos. Con un reclamo más largo, un mensaje cortado se queda sin
  // entregar mucho más tiempo; con uno más corto, dos clics seguidos podrían entregar dos veces.
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio())
  await hastaQueEntregue(1)

  estado.entregaComportamiento = null
  mock.timers.tick(4 * MIN_MS)
  assert.equal(estadoDe(await POST(envio())), 'usado', 'a los 4 minutos el reclamo sigue vivo')
  assert.equal(estado.entregas.length, 1)

  mock.timers.tick(2 * MIN_MS)
  assert.equal(estadoDe(await POST(envio())), 'ok', 'a los 6 minutos el enlace completa la entrega')
  assert.equal(estado.entregas.length, 2)
})

test('una entrega completada no se repite nunca, ni pasado el plazo', async () => {
  mensajeNuevo()
  assert.equal(estadoDe(await POST(envio())), 'ok')
  assert.equal(estado.entregas.length, 1)

  pasaElPlazo()
  assert.equal(estadoDe(await POST(envio())), 'usado')
  assert.equal(estadoDe(await GET(previa())), 'usado')
  assert.equal(estado.entregas.length, 1)
})

test('el reintento mantiene el vencimiento de 12 meses; si vuelve a fallar, vuelve a 7 días', async () => {
  const doc = mensajeNuevo()
  const creado = doc.createdAt
  estado.entregaComportamiento = async () => {
    throw new Error('corte')
  }
  await POST(envio())
  const doceMeses = new Date(creado)
  doceMeses.setUTCMonth(doceMeses.getUTCMonth() + 12)
  assert.equal(estado.doc.vencimiento.toISOString(), doceMeses.toISOString())

  pasaElPlazo()
  estado.entregaComportamiento = async () => false
  assert.equal(estadoDe(await POST(envio())), 'error')
  assert.equal(estado.doc.confirmado, false)
  assert.equal(estado.doc.vencimiento.getTime(), creado.getTime() + 7 * DIA_MS)

  // Y como vuelve a ser un mensaje sin confirmar, se puede confirmar de nuevo en seguida.
  estado.entregaComportamiento = null
  assert.equal(estadoDe(await POST(envio())), 'ok')
  assert.equal(estado.doc.vencimiento.toISOString(), doceMeses.toISOString())
})

test('el reintento sigue sujeto a los 7 días del enlace', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio())
  await hastaQueEntregue(1)

  mock.timers.tick(8 * DIA_MS)
  estado.entregaComportamiento = null // si el plazo no se respetara, entregaría y fallaría la aserción, no colgaría
  const segunda = await POST(envio())
  assert.equal(estadoDe(segunda), 'invalido')
  assert.equal(estado.entregas.length, 1)
})

// --- (b) simultáneas ----------------------------------------------------------------

test('dos confirmaciones a la vez entregan una sola vez', async () => {
  mensajeNuevo()
  const [a, b] = await Promise.all([POST(envio()), POST(envio())])
  assert.deepEqual([estadoDe(a), estadoDe(b)].sort(), ['ok', 'usado'])
  assert.equal(estado.entregas.length, 1)
})

test('dos reintentos a la vez, pasado el plazo, entregan una sola vez', async () => {
  mensajeNuevo()
  estado.entregaComportamiento = () => new Promise(() => {})
  POST(envio())
  await hastaQueEntregue(1)

  estado.entregaComportamiento = null
  pasaElPlazo()
  const [a, b] = await Promise.all([POST(envio()), POST(envio())])
  assert.deepEqual([estadoDe(a), estadoDe(b)].sort(), ['ok', 'usado'])
  assert.equal(estado.entregas.length, 2, 'el intento cortado y un único reintento')
})

// --- (c) mensajes anteriores al cambio ----------------------------------------------

test('un mensaje confirmado antes del cambio (sin campos de entrega) no se reenvía nunca', async () => {
  const doc = mensajeNuevo()
  Object.assign(doc, {
    confirmado: true,
    confirmadoEn: new Date(Date.now() - 2 * DIA_MS),
    vencimiento: new Date('2027-12-01T00:00:00Z'),
  })
  for (const salto of [0, 30 * MIN_MS, 3 * DIA_MS]) {
    mock.timers.tick(salto)
    assert.equal(estadoDe(await POST(envio())), 'usado')
    assert.equal(estadoDe(await GET(previa())), 'usado')
  }
  assert.equal(estado.entregas.length, 0)
  assert.equal(estado.actualizacionesAtomica.length, 0)
})
