// Ejecuta el GET y el POST de confirmación con el modelo y la entrega sustituidos por dobles.
// El GET solo lee y ofrece el botón; el POST confirma. Así se ve qué escribe cada uno, qué
// documento y qué destinatario recibe la entrega, y qué se reabre si falla.
process.env.AC_ESPIA_ENTREGA = '1'

const { test, beforeEach } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { GET, POST } = await import('../app/api/contact/confirm/route.js')
const { reiniciarLimites } = await import('../lib/rate-limit.js')
const { NOTIFY_EMAIL } = await import('./dobles/resend.mjs')
const { reiniciar, estado } = await import('./dobles/estado.mjs')

const { createHash } = await import('node:crypto')

const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const HASH = createHash('sha256').update(TOKEN).digest('hex')
const DIA_MS = 24 * 60 * 60 * 1000

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

function preparar({ resultado = true, createdAt = new Date() } = {}) {
  const doc = {
    _id: 'm1',
    tokenHash: HASH,
    token: null,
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

const envio = (token = TOKEN) =>
  new Request('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
  })

// --- GET: solo lee y ofrece el botón ------------------------------------------------

test('el GET con un token válido no escribe nada y ofrece el botón', async () => {
  const doc = preparar()
  const respuesta = await GET(peticion())
  assert.equal(respuesta.status, 303)
  assert.match(respuesta.headers.get('location'), /estado=pendiente/)
  assert.match(respuesta.headers.get('location'), new RegExp(`token=${TOKEN}`))
  assert.equal(estado.actualizaciones.length, 0)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
  assert.equal(doc.confirmado, false)
})

test('un token con forma inválida no llega a la base de datos', async () => {
  preparar()
  const respuesta = await GET(peticion('no-es-un-uuid'))
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.consultas.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un token ya usado dice que se usó y no ofrece el formulario', async () => {
  const doc = preparar()
  estado.doc = { ...doc, confirmado: true }
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un token ya usado sigue siendo «usado» aunque haya caducado', async () => {
  const doc = preparar({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  estado.doc = { ...doc, confirmado: true }
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un token caducado no ofrece el formulario', async () => {
  preparar({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})

// --- POST: confirma y entrega -------------------------------------------------------

test('el POST confirma, entrega el documento y avisa a NOTIFY_EMAIL', async () => {
  preparar()
  const respuesta = await POST(envio())
  assert.equal(respuesta.status, 303)
  assert.match(respuesta.headers.get('location'), /estado=ok/)
  assert.equal(estado.entregas.length, 1)
  assert.equal(estado.entregas[0].doc.confirmado, true)
  assert.equal(estado.entregas[0].destinatarioAviso, NOTIFY_EMAIL)
  assert.equal(estado.entregas[0].siteUrl, 'https://always.test')
})

test('el POST reclama el mensaje con una actualización atómica que solo casa con sin confirmar o entrega a medias', async () => {
  preparar()
  await POST(envio())
  assert.equal(estado.actualizacionesAtomica.length, 1)
  const { filtro } = estado.actualizacionesAtomica[0]
  assert.equal(filtro._id, 'm1')
  assert.deepEqual(Object.keys(filtro).sort(), ['$or', '_id', 'createdAt'])
  assert.ok(filtro.$or.some((rama) => rama.confirmado === false), 'reclama un mensaje sin confirmar')
  assert.equal(estado.actualizacionesAtomica[0].actualizacion.confirmado, true)
})

test('si la entrega falla, reabre solo el token de ese mensaje', async () => {
  const doc = preparar({ resultado: false })
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=error/)
  assert.equal(estado.actualizaciones.length, 1)
  // Solo revierte si el reclamo sigue siendo el de este intento: _id y el valor exacto que escribió.
  const reclamo = estado.actualizacionesAtomica[0].actualizacion.entregaReclamadaEn
  assert.ok(reclamo instanceof Date)
  assert.deepEqual(estado.actualizaciones[0].filtro, { _id: 'm1', entregaReclamadaEn: reclamo })
  const { vencimiento, ...resto } = estado.actualizaciones[0].actualizacion
  assert.deepEqual(resto, { confirmado: false, confirmadoEn: null, entregaReclamadaEn: null })
  // Vuelve a sin confirmar: el vencimiento de 7 días, no el de 12 meses.
  assert.equal(vencimiento.getTime(), doc.createdAt.getTime() + 7 * DIA_MS)
})

test('un segundo POST no confirma ni entrega dos veces', async () => {
  const doc = preparar()
  await POST(envio())
  assert.equal(estado.entregas.length, 1)

  // Entre las dos peticiones la base ya tiene el mensaje confirmado.
  estado.doc = { ...doc, confirmado: true }
  estado.confirmado = null
  const respuesta = await POST(envio())

  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.entregas.length, 1)
  assert.equal(estado.actualizacionesAtomica.length, 1)
  // La única escritura suelta es la del primer POST: marcar la entrega como hecha.
  assert.equal(estado.actualizaciones.length, 1)
  assert.deepEqual(Object.keys(estado.actualizaciones[0].actualizacion), ['entregadoEn'])
})

test('si otra petición consume el token a la vez, no entrega ni reabre nada', async () => {
  preparar()
  // findOne lo encuentra sin confirmar, pero el update atómico ya no: la carrera real.
  estado.confirmado = null
  const respuesta = await POST(envio())
  // La fila sigue libre al releerla: se invita a reabrir el enlace.
  assert.match(respuesta.headers.get('location'), /estado=error/)
  assert.equal(estado.entregas.length, 0)
  assert.equal(estado.actualizaciones.length, 0)
})

test('un POST con token inválido no llega a la base de datos', async () => {
  preparar()
  const respuesta = await POST(envio('no-es-un-uuid'))
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.consultas.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un POST sin formulario responde enlace no válido', async () => {
  preparar()
  const respuesta = await POST(
    new Request('https://always.test/api/contact/confirm', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'token=' + TOKEN,
    }),
  )
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.consultas.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('un POST con token caducado no confirma ni entrega', async () => {
  preparar({ createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=invalido/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('el sexto POST al mismo token se corta sin tocar la base', async () => {
  preparar()
  for (let i = 0; i < 5; i += 1) {
    const respuesta = await POST(envio())
    assert.match(respuesta.headers.get('location'), /estado=ok/, `petición ${i + 1}`)
  }
  const sexta = await POST(envio())
  assert.match(sexta.headers.get('location'), /estado=limite/)
  assert.equal(estado.consultas.length, 5)
  assert.equal(estado.entregas.length, 5)
})

// --- Vencimiento al confirmar -------------------------------------------------------

test('al confirmar, el vencimiento se reescribe a 12 meses desde la recepción, en el mismo update', async () => {
  // El token vale 7 días: se prueba con un mensaje reciente (fecha relativa a ahora).
  const reciente = new Date(Date.now() - DIA_MS)
  preparar({ createdAt: reciente })
  await POST(envio())
  assert.equal(estado.actualizacionesAtomica.length, 1)
  const { vencimiento } = estado.actualizacionesAtomica[0].actualizacion
  assert.ok(vencimiento instanceof Date)
  const esperado = new Date(reciente)
  esperado.setUTCMonth(esperado.getUTCMonth() + 12)
  assert.equal(vencimiento.toISOString(), esperado.toISOString())
})

// --- Tope por IP en el GET ----------------------------------------------------------

test('el GET corta por IP con la página de límite, sin consultar Mongo', async () => {
  preparar()
  for (let i = 0; i < 10; i += 1) {
    const respuesta = await GET(peticion())
    assert.match(respuesta.headers.get('location'), /estado=pendiente/, `petición ${i + 1}`)
  }
  assert.equal(estado.consultas.length, 10)
  const undecima = await GET(peticion())
  assert.match(undecima.headers.get('location'), /estado=limite/)
  assert.equal(estado.consultas.length, 10, 'la petición cortada no consulta Mongo')
})

// --- Tope por IP antes de leer el cuerpo del POST ----------------------------------

function peticionEspia() {
  const lecturas = []
  const base = envio()
  const espia = {
    url: base.url,
    method: 'POST',
    headers: base.headers,
    get body() {
      lecturas.push('body')
      return base.body
    },
    formData() {
      lecturas.push('formData')
      return base.formData()
    },
    text() {
      lecturas.push('text')
      return base.text()
    },
  }
  return { espia, lecturas }
}

test('el POST que se pasa del tope por IP no lee el cuerpo', async () => {
  preparar()
  // Diez peticiones con token mal formado gastan el tope por IP sin tocar el de token.
  for (let i = 0; i < 10; i += 1) {
    const respuesta = await POST(envio('no-es-un-uuid'))
    assert.match(respuesta.headers.get('location'), /estado=invalido/, `petición ${i + 1}`)
  }
  const { espia, lecturas } = peticionEspia()
  const respuesta = await POST(espia)
  assert.match(respuesta.headers.get('location'), /estado=limite/)
  assert.deepEqual(lecturas, [], 'no se ha tocado el cuerpo')
  assert.equal(estado.consultas.length, 0)
})

test('un cuerpo por encima del tope devuelve la página de error, no un 500', async () => {
  preparar()
  const grande = new Request('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: TOKEN, relleno: 'x'.repeat(5000) }).toString(),
  })
  const respuesta = await POST(grande)
  assert.equal(respuesta.status, 303)
  assert.match(respuesta.headers.get('location'), /estado=error/)
  assert.equal(estado.consultas.length, 0)
  assert.equal(estado.entregas.length, 0)
})

// --- Token hasheado -----------------------------------------------------------------

test('un mensaje nuevo (solo tokenHash) se encuentra y se confirma con el token en claro del enlace', async () => {
  const doc = preparar()
  delete doc.token
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=ok/)
  assert.equal(estado.entregas.length, 1)
  assert.equal(estado.actualizacionesAtomica[0].actualizacion.tokenHash, HASH)
})

test('al confirmar, el token en claro de una fila a medio migrar se vacía', async () => {
  // El script de conservación migra el hash en una pasada y vacía el claro en otra: entre las
  // dos, la fila tiene el token en claro y su hash. El enlace la confirma, y el token (el
  // secreto que permite confirmar) no puede quedarse guardado en claro.
  const doc = preparar()
  doc.token = TOKEN
  estado.modeloVivo = true
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=ok/)
  assert.equal(estado.doc.tokenHash, HASH)
  assert.equal(estado.doc.token, null, 'el token en claro se vacía')
})

test('una fila heredada con el token en claro y sin tokenHash ya no se confirma ni se entrega', async () => {
  const doc = preparar()
  delete doc.tokenHash
  doc.token = TOKEN
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
  assert.equal(estado.actualizacionesAtomica.length, 0)
  assert.equal(estado.entregas.length, 0)
})

test('el GET tampoco ofrece el botón para una fila heredada con el token en claro', async () => {
  const doc = preparar()
  delete doc.tokenHash
  doc.token = TOKEN
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=usado/)
})

test('la consulta busca por tokenHash y solo encuentra mensajes sin confirmar o con la entrega a medias', async () => {
  preparar()
  await GET(peticion())
  const filtro = estado.consultas[0]
  assert.equal(filtro.tokenHash, HASH)
  assert.equal(filtro.token, undefined, 'no busca por el token en claro')
  // Solo encuentra mensajes sin confirmar o con la entrega a medias, nunca los ya entregados.
  assert.equal(filtro.confirmado, undefined)
  assert.ok(filtro.$or.some((rama) => rama.confirmado === false))
})

test('un token que no coincide con ningún hash no encuentra nada', async () => {
  preparar()
  const otro = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const respuesta = await GET(peticion(otro))
  assert.match(respuesta.headers.get('location'), /estado=usado/)
})

// --- Edad en el filtro atómico del POST ---------------------------------------------

test('el filtro atómico del POST exige que el mensaje no haya cumplido los 7 días', async () => {
  const reciente = new Date(Date.now() - DIA_MS)
  preparar({ createdAt: reciente })
  const antes = Date.now()
  await POST(envio())
  const despues = Date.now()
  const limite = estado.actualizacionesAtomica[0].filtro.createdAt.$gt
  assert.ok(limite instanceof Date)
  assert.ok(limite.getTime() >= antes - 7 * DIA_MS && limite.getTime() <= despues - 7 * DIA_MS)
})

test('si el mensaje cumple los 7 días entre la lectura y el update, no se confirma ni se entrega', async () => {
  // findOne lo ve vigente (hace 7 días menos un minuto)...
  preparar({ createdAt: new Date(Date.now() - 7 * DIA_MS + 60_000) })
  // ...y justo después queda fuera de plazo: el update atómico ya no lo encuentra.
  estado.despuesDeFindOne = (doc) => {
    doc.createdAt = new Date(Date.now() - 8 * DIA_MS)
  }
  const respuesta = await POST(envio())
  assert.equal(estado.actualizacionesAtomica.length, 1, 'se intentó el update')
  assert.doesNotMatch(respuesta.headers.get('location'), /estado=ok/)
  assert.equal(estado.entregas.length, 0)
  assert.equal(estado.actualizaciones.length, 0)
})

// --- GET y POST no comparten el presupuesto por IP ----------------------------------

test('diez previsualizaciones del enlace (GET) no consumen el clic de confirmación (POST)', async () => {
  preparar()
  for (let i = 0; i < 10; i += 1) await GET(peticion())
  assert.match((await GET(peticion())).headers.get('location'), /estado=limite/)
  const respuesta = await POST(envio())
  assert.match(respuesta.headers.get('location'), /estado=ok/)
})

test('diez POST de la misma IP no consumen el tope del GET', async () => {
  preparar()
  for (let i = 0; i < 10; i += 1) await POST(envio('no-es-un-uuid'))
  assert.match((await POST(envio('no-es-un-uuid'))).headers.get('location'), /estado=limite/)
  const respuesta = await GET(peticion())
  assert.match(respuesta.headers.get('location'), /estado=pendiente/)
})

// --- Content-Type exacto ------------------------------------------------------------

const conTipo = (tipo) =>
  new Request('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: { 'content-type': tipo },
    body: new URLSearchParams({ token: TOKEN }).toString(),
  })

test('el Content-Type admite parámetros y mayúsculas, pero el tipo de medio ha de ser el exacto', async () => {
  for (const tipo of [
    'application/x-www-form-urlencoded; charset=UTF-8',
    'Application/X-WWW-Form-Urlencoded;charset=utf-8',
    'application/x-www-form-urlencoded ; charset=UTF-8',
  ]) {
    reiniciar()
    await reiniciarLimites()
    preparar()
    assert.match((await POST(conTipo(tipo))).headers.get('location'), /estado=ok/, tipo)
  }
  for (const tipo of [
    'application/x-www-form-urlencoded-evil',
    'application/x-www-form-urlencodedx',
    'application/x-www-form-urlencoded+json',
    'multipart/form-data; boundary=application/x-www-form-urlencoded',
    '',
  ]) {
    reiniciar()
    await reiniciarLimites()
    preparar()
    const respuesta = await POST(conTipo(tipo))
    assert.match(respuesta.headers.get('location'), /estado=invalido/, `«${tipo}»`)
    assert.equal(estado.consultas.length, 0, `«${tipo}» no llega a la base`)
  }
})

// --- Valor exacto del tope de bytes del cuerpo --------------------------------------

function cuerpoDe(bytes) {
  const base = `token=${TOKEN}&r=`
  return base + 'x'.repeat(bytes - base.length)
}
const conCuerpo = (texto) =>
  new Request('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: texto,
  })

test('el tope del cuerpo es de 1.000 bytes exactos: 1.000 pasa y 1.001 no', async () => {
  preparar()
  assert.match((await POST(conCuerpo(cuerpoDe(1000)))).headers.get('location'), /estado=ok/)
  reiniciar()
  await reiniciarLimites()
  preparar()
  const sobrepasa = await POST(conCuerpo(cuerpoDe(1001)))
  assert.match(sobrepasa.headers.get('location'), /estado=error/)
  assert.equal(estado.consultas.length, 0)
})
