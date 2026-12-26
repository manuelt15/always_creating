import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { POST } from '../app/api/contact/route.js'
import { reiniciarLimites } from '../lib/rate-limit.js'
import { reiniciar, estado } from './dobles/estado.mjs'

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

const peticion = (body, { ip = '1.1.1.1', texto } = {}) =>
  new Request('https://always.test/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: texto ?? JSON.stringify(body),
  })

const valido = (extra = {}) => ({
  name: 'Ana',
  email: 'ana@example.com',
  message: 'Hola',
  ...extra,
})

test('un cuerpo por encima del tope responde 413, no 500', async () => {
  const respuesta = await POST(peticion(valido({ message: 'a'.repeat(12_000) })))
  assert.equal(respuesta.status, 413)
  assert.equal(estado.creados.length, 0)
})

test('el límite por destinatario corta el tercer mensaje a la misma dirección', async () => {
  const cuerpo = valido({ email: 'ana@example.com' })
  assert.equal((await POST(peticion(cuerpo, { ip: '10.0.0.1' }))).status, 201)
  assert.equal((await POST(peticion(cuerpo, { ip: '10.0.0.2' }))).status, 201)
  assert.equal((await POST(peticion(cuerpo, { ip: '10.0.0.3' }))).status, 429)
  // El 429 tiene que cortar antes de guardar: solo las dos primeras altas dejan fila.
  assert.equal(estado.creados.length, 2)
  assert.equal(estado.envios.length, 2)
})

test('el tope global no cae al límite por defecto de cinco', async () => {
  for (let i = 0; i < 6; i += 1) {
    const respuesta = await POST(
      peticion(valido({ email: `persona${i}@example.com` }), { ip: `10.1.0.${i}` }),
    )
    assert.equal(respuesta.status, 201, `la petición ${i + 1} debería pasar`)
  }
})

test('un cuerpo inválido responde 400 y no crea fila ni envía correo', async () => {
  const casos = [
    valido({ name: '   ' }),
    valido({ email: 'no-es-un-correo' }),
    valido({ about: 'experimento-que-no-existe' }),
    valido({ kind: 'otro' }),
  ]
  for (const [i, cuerpo] of casos.entries()) {
    const respuesta = await POST(peticion(cuerpo, { ip: `10.2.0.${i}` }))
    assert.equal(respuesta.status, 400, JSON.stringify(cuerpo))
  }
  assert.equal(estado.creados.length, 0)
  assert.equal(estado.envios.length, 0)
})

test('un JSON malformado responde 400, no 500', async () => {
  const respuesta = await POST(peticion(valido(), { texto: '{"name": "Ana",' }))
  assert.equal(respuesta.status, 400)
  assert.equal(estado.creados.length, 0)
})

test('un alta correcta responde 201 y conserva la fila', async () => {
  const respuesta = await POST(peticion(valido()))
  assert.equal(respuesta.status, 201)
  assert.deepEqual(await respuesta.json(), { success: true, pending: true })
  assert.equal(estado.creados.length, 1)
  assert.equal(estado.borrados.length, 0)
})

test('guarda el mensaje sin confirmar, con tokenHash y con vencimiento a 7 días', async () => {
  const antes = Date.now()
  await POST(peticion(valido({ kind: 'comment', about: 'campo-dither' })))
  const { datos } = estado.creados[0]
  assert.match(datos.tokenHash, /^[0-9a-f]{64}$/)
  assert.equal(datos.confirmado, undefined)
  assert.ok(datos.vencimiento instanceof Date)
  assert.equal(datos.vencimiento.getTime() - datos.createdAt.getTime(), 7 * 24 * 60 * 60 * 1000)
  assert.ok(datos.createdAt.getTime() >= antes)
  assert.equal(datos.kind, 'comment')
})

test('el token se guarda hasheado: el claro solo va en el enlace del correo', async () => {
  await POST(peticion(valido()))
  const { datos } = estado.creados[0]
  assert.equal(datos.token, undefined, 'no se guarda el token en claro')
  const enlace = estado.envios[0].html.match(/token=([0-9a-f-]{36})/i)
  assert.ok(enlace, 'el correo lleva el token en claro')
  assert.equal(datos.tokenHash, createHash('sha256').update(enlace[1]).digest('hex'))
  assert.notEqual(datos.tokenHash, enlace[1])
})

test('el correo de verificación lleva el token y nada de lo que escribió la persona', async () => {
  await POST(peticion(valido({ name: 'Ana Secreta', message: 'Hola privada' })))
  assert.equal(estado.envios.length, 1)
  const { html, to, subject } = estado.envios[0]
  assert.equal(to, 'ana@example.com')
  assert.match(html, /token=/)
  assert.doesNotMatch(html, /Ana Secreta|Hola privada/)
  assert.match(subject, /always creating/)
})

test('si el correo de verificación falla, responde 502 y borra la fila huérfana', async () => {
  estado.respuestaEnvio = async () => ({ ok: false, error: new Error('rechazado') })
  const respuesta = await POST(peticion(valido()))
  assert.equal(respuesta.status, 502)
  assert.equal(estado.borrados.length, 1)
  assert.deepEqual(estado.borrados[0], { _id: estado.creados[0].doc._id })
})

test('guarda el correo normalizado, no el valor crudo que llegó', async () => {
  const respuesta = await POST(
    peticion(valido({ email: '  ana@example.com  ' }), { ip: '11.0.0.1' }),
  )
  assert.equal(respuesta.status, 201)
  assert.equal(estado.creados[0].datos.email, 'ana@example.com')
  assert.equal(estado.envios[0].to, 'ana@example.com')
})

test('en producción, sin NEXT_PUBLIC_SITE_URL responde 500 y no guarda la fila', async () => {
  const previoEntorno = process.env.VERCEL_ENV
  const previoSitio = process.env.NEXT_PUBLIC_SITE_URL
  process.env.VERCEL_ENV = 'production'
  delete process.env.NEXT_PUBLIC_SITE_URL
  try {
    const respuesta = await POST(peticion(valido(), { ip: '11.0.0.2' }))
    assert.equal(respuesta.status, 500)
    assert.equal(estado.creados.length, 0)
    assert.equal(estado.envios.length, 0)
  } finally {
    if (previoEntorno === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = previoEntorno
    if (previoSitio === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
    else process.env.NEXT_PUBLIC_SITE_URL = previoSitio
  }
})

const CORREOS_NO_TEXTUALES = [
  ['ausente', undefined],
  ['null', null],
  ['123', 123],
  ['false', false],
  ['[]', []],
  ['{}', {}],
]

for (const [caso, email] of CORREOS_NO_TEXTUALES) {
  test(`un correo ${caso} responde 400 sin gastar cupos, guardar ni enviar`, async () => {
    const errores = []
    mock.method(console, 'error', (...args) => errores.push(args))
    let respuesta
    try {
      respuesta = await POST(peticion({ name: 'Ana', message: 'Hola', email }))
    } finally {
      mock.restoreAll()
    }
    assert.equal(respuesta.status, 400)
    assert.deepEqual(await respuesta.json(), { error: 'Email is required' })
    assert.equal(estado.creados.length, 0)
    assert.equal(estado.envios.length, 0)
    // Solo el cubo de la IP: ni el global ni el del destinatario se tocan.
    const cubos = [...estado.colecciones.get('ratelimits').keys()]
    assert.deepEqual(cubos, [createHash('sha256').update('contacto:1.1.1.1').digest('hex')])
    assert.deepEqual(errores, [])
  })
}

test('un correo vacío o mal escrito conserva su 400, y uno con espacios e invisibles se normaliza', async () => {
  const casos = [
    ['', 'Email is required'],
    ['   ', 'Email is required'],
    ['no-es-un-correo', 'Invalid email'],
  ]
  for (const [i, [email, error]] of casos.entries()) {
    const respuesta = await POST(peticion(valido({ email }), { ip: `12.0.0.${i}` }))
    assert.equal(respuesta.status, 400, JSON.stringify(email))
    assert.deepEqual(await respuesta.json(), { error })
  }
  const respuesta = await POST(peticion(valido({ email: '  ana\u200B@example.com  ' }), { ip: '12.0.0.9' }))
  assert.equal(respuesta.status, 201)
  assert.equal(estado.creados.length, 1)
  assert.equal(estado.creados[0].datos.email, 'ana@example.com')
  assert.equal(estado.envios.length, 1)
  assert.equal(estado.envios[0].to, 'ana@example.com')
})
