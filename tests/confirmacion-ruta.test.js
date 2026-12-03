// Ejecuta el GET de confirmación con el modelo y la entrega sustituidos por dobles.
// Así se ve qué documento y qué destinatario recibe la entrega, y qué se reabre si falla.
process.env.AC_ESPIA_ENTREGA = '1'

const { test, beforeEach } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { GET } = await import('../app/api/contact/confirm/route.js')
const { NOTIFY_EMAIL } = await import('./dobles/resend.mjs')
const { reiniciar, estado } = await import('./dobles/estado.mjs')

const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

beforeEach(() => {
  reiniciar()
})

function preparar({ resultado = true, createdAt = new Date() } = {}) {
  const doc = {
    _id: 'm1',
    token: TOKEN,
    confirmado: false,
    confirmadoEn: null,
    createdAt,
    name: 'Ana',
    email: 'ana@example.com',
    message: 'Hola',
    kind: 'comment',
    about: 'campo-dither',
  }
  estado.doc = doc
  estado.confirmado = { ...doc, confirmado: true, confirmadoEn: new Date() }
  estado.entregaResultado = resultado
  return doc
}

const peticion = (token = TOKEN) =>
  new Request(`https://always.test/api/contact/confirm?token=${token}`)

test('entrega el documento ya confirmado y avisa a NOTIFY_EMAIL', async () => {
  preparar()
  const respuesta = await GET(peticion())
  assert.equal(respuesta.status, 303)
  assert.match(respuesta.headers.get('location'), /estado=ok/)
  assert.equal(estado.entregas.length, 1)
  assert.equal(estado.entregas[0].doc.confirmado, true)
  assert.equal(estado.entregas[0].destinatarioAviso, NOTIFY_EMAIL)
  assert.equal(estado.entregas[0].siteUrl, 'https://always.test')
})

test('si la entrega falla, reabre solo el token de ese mensaje', async () => {
  preparar({ resultado: false })
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=error/)
  assert.equal(estado.actualizaciones.length, 1)
  assert.deepEqual(estado.actualizaciones[0].filtro, { _id: 'm1' })
  assert.deepEqual(estado.actualizaciones[0].actualizacion, {
    confirmado: false,
    confirmadoEn: null,
  })
})

test('consume el token con una actualización atómica que exige confirmado:false', async () => {
  preparar()
  await GET(peticion())
  assert.equal(estado.actualizacionesAtomica.length, 1)
  assert.deepEqual(estado.actualizacionesAtomica[0].filtro, {
    _id: 'm1',
    confirmado: false,
  })
  assert.equal(estado.actualizacionesAtomica[0].actualizacion.confirmado, true)
})

test('un token con forma inválida no llega a la base de datos', async () => {
  preparar()
  const respuesta = await GET(peticion('no-es-un-uuid'))
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.consultas.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un token ya usado no se vuelve a entregar', async () => {
  preparar()
  estado.doc = null
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.entregas.length, 0)
})

test('un token ya usado sigue siendo «usado» aunque haya caducado', async () => {
  const doc = preparar({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  estado.doc = { ...doc, confirmado: true }
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.entregas.length, 0)
})

test('si otra petición consume el token a la vez, no entrega ni reabre nada', async () => {
  preparar()
  // findOne lo encuentra sin confirmar, pero el update atómico ya no: la carrera real.
  estado.confirmado = null
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.entregas.length, 0)
  assert.equal(estado.actualizaciones.length, 0)
})

test('un token caducado no confirma ni entrega', async () => {
  preparar({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})
