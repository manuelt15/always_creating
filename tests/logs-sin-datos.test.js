// Los fallos de Resend y de Mongo no deben dejar en el log ni el correo ni el texto de
// quien escribió. Se ejecutan las rutas de verdad, con los dobles del cargador.
process.env.AC_DOBLE_RESEND = '1'

const { test, beforeEach, mock } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { sendEmail } = await import('../lib/resend.js')
const { POST: enviarContacto } = await import('../app/api/contact/route.js')
const { GET: previsualizar, POST: confirmar } = await import('../app/api/contact/confirm/route.js')
const { reiniciar, estado } = await import('./dobles/estado.mjs')
const { comprobarLimite, reiniciarLimites } = await import('../lib/rate-limit.js')

const MARCADOR = 'MARCADOR_FICTICIO@example.invalid'
const CERRADO = { ok: false, restantes: 0, reintentarEn: 30, fallo: true }

// Aquí se guardan los argumentos sin aplanar: cada aviso debe ser un único literal.
function espiarLlamadas() {
  const llamadas = []
  mock.method(console, 'error', (...args) => llamadas.push(args))
  return llamadas
}

test('si falla la lectura del enlace, el GET registra un aviso fijo', async () => {
  estado.falloFindOne = new Error(`Mongo: ${MARCADOR}`)
  const llamadas = espiarLlamadas()
  let respuesta
  try {
    respuesta = await previsualizar(
      new Request('https://always.test/api/contact/confirm?token=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    )
  } finally {
    mock.restoreAll()
  }
  assert.deepEqual(llamadas, [['Confirm link error']])
  assert.equal(respuesta.status, 303)
  assert.match(respuesta.headers.get('location'), /estado=error/)
})

test('si falla el índice del limitador, se registra un aviso fijo una sola vez', async () => {
  estado.falloIndice = new Error(`índice: ${MARCADOR}`)
  let conteos = 0
  estado.antesDeContar = () => { conteos += 1 }
  const llamadas = espiarLlamadas()
  const resultados = []
  try {
    resultados.push(await comprobarLimite('prueba'))
    resultados.push(await comprobarLimite('prueba'))
  } finally {
    mock.restoreAll()
  }
  assert.deepEqual(llamadas, [['Rate limit index error']])
  assert.deepEqual(resultados, [CERRADO, CERRADO])
  assert.equal(estado.intentosIndice, 2)
  assert.equal(conteos, 0)
})

test('si falla el contador del limitador, se registra un aviso fijo', async () => {
  estado.antesDeContar = () => { throw new Error(`contador: ${MARCADOR}`) }
  const llamadas = espiarLlamadas()
  let resultado
  try {
    resultado = await comprobarLimite('prueba')
  } finally {
    mock.restoreAll()
  }
  assert.deepEqual(llamadas, [['Rate limit error']])
  assert.deepEqual(resultado, CERRADO)
})

const TOKEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

function espiarErrores() {
  const lineas = []
  mock.method(console, 'error', (...args) => lineas.push(args.join(' ')))
  return lineas
}

test('un envío rechazado no copia al log el texto de Resend', async () => {
  estado.respuestaSdk = {
    data: null,
    error: { name: 'validation_error', message: 'destinatario ana@example.com rechazado' },
  }
  const lineas = espiarErrores()
  try {
    const resultado = await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
    assert.equal(resultado.ok, false)
  } finally {
    mock.restoreAll()
  }
  const log = lineas.join('\n')
  assert.match(log, /validation_error/)
  assert.doesNotMatch(log, /ana@example\.com/)
})

test('una excepción del SDK tampoco deja el correo en el log', async () => {
  estado.sdkLanza = new Error('fallo para ana@example.com')
  const lineas = espiarErrores()
  try {
    await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  } finally {
    mock.restoreAll()
  }
  assert.doesNotMatch(lineas.join('\n'), /ana@example\.com/)
})

test('un fallo al guardar el contacto no deja el correo en el log', async () => {
  estado.falloCreate = new Error('E11000 duplicate key: ana@example.com')
  const lineas = espiarErrores()
  let respuesta
  try {
    respuesta = await enviarContacto(
      new Request('https://always.test/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '7.7.7.7' },
        body: JSON.stringify({ name: 'Ana', email: 'ana@example.com', message: 'Hola' }),
      }),
    )
  } finally {
    mock.restoreAll()
  }
  assert.equal(respuesta.status, 500)
  assert.doesNotMatch(lineas.join('\n'), /ana@example\.com/)
})

test('un fallo al leer la confirmación no deja el correo en el log', async () => {
  estado.falloFindOne = new Error('Mongo: no se pudo leer ana@example.com')
  const lineas = espiarErrores()
  let respuesta
  try {
    respuesta = await confirmar(
      new Request('https://always.test/api/contact/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: TOKEN }).toString(),
      }),
    )
  } finally {
    mock.restoreAll()
  }
  assert.match(respuesta.headers.get('location'), /estado=error/)
  assert.doesNotMatch(lineas.join('\n'), /ana@example\.com/)
})
