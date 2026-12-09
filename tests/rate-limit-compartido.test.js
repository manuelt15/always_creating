// Hallazgo 002: el contador vive en Mongo (colección `ratelimits`), no en un Map del
// módulo. «Dos instancias» = dos cargas independientes del módulo (cada una con su propio
// estado de módulo, como dos lambdas de Vercel) que comparten solo el almacén del doble.
import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { reiniciar, estado } from './dobles/estado.mjs'
import { POST as enviarContacto } from '../app/api/contact/route.js'
import { GET as comprobarEnlace } from '../app/api/contact/confirm/route.js'

const instanciaA = await import('../lib/rate-limit.js?instancia=a')
const instanciaB = await import('../lib/rate-limit.js?instancia=b')

beforeEach(async () => {
  reiniciar()
  mock.timers.reset()
})

test('las dos «instancias» son cargas distintas del módulo', () => {
  assert.notEqual(instanciaA.comprobarLimite, instanciaB.comprobarLimite)
})

test('10 envíos por una instancia y 1 por otra suman 11: el último se corta', async () => {
  const opciones = { limite: 10, ventanaMs: 60_000 }
  for (let i = 1; i <= 10; i += 1) {
    assert.equal((await instanciaA.comprobarLimite('contacto:1.1.1.1', opciones)).ok, true, `A ${i}`)
  }
  const ultimo = await instanciaB.comprobarLimite('contacto:1.1.1.1', opciones)
  assert.equal(ultimo.ok, false)
  assert.equal(ultimo.restantes, 0)
  assert.ok(ultimo.reintentarEn > 0)
  assert.ok(estado.colecciones.has('ratelimits'), 'la cuenta está en la colección ratelimits')
  assert.equal(estado.colecciones.get('ratelimits').size, 1)
})

test('peticiones simultáneas: el $inc es atómico y no se cuela ninguna de más', async () => {
  const resultados = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      (i % 2 ? instanciaA : instanciaB).comprobarLimite('contacto:2.2.2.2', { limite: 5 }),
    ),
  )
  assert.equal(resultados.filter((r) => r.ok).length, 5)
})

test('el documento lleva expiraEn = inicio + ventana y hay índice TTL sobre expiraEn', async () => {
  // Instancia nueva: el índice se pide una vez por arranque en frío.
  const arranque = await import('../lib/rate-limit.js?instancia=ttl')
  await arranque.comprobarLimite('contacto:3.3.3.3', { limite: 5, ventanaMs: 3_600_000 })
  const [doc] = [...estado.colecciones.get('ratelimits').values()]
  assert.equal(doc.expiraEn.getTime(), doc.inicio + 3_600_000)
  const indice = estado.indices.find((i) => i.nombre === 'ratelimits')
  assert.deepEqual(indice.clave, { expiraEn: 1 })
  assert.equal(indice.opciones.expireAfterSeconds, 0)
})

test('con el documento caducado pero aún sin borrar por el TTL, la ventana se reinicia', async () => {
  mock.timers.enable({ apis: ['Date'] })
  const opciones = { limite: 1, ventanaMs: 1000 }
  assert.equal((await instanciaA.comprobarLimite('k', opciones)).ok, true)
  assert.equal((await instanciaA.comprobarLimite('k', opciones)).ok, false)
  mock.timers.tick(1500) // Mongo no ha pasado el TTL todavía: el documento sigue ahí
  assert.equal(estado.colecciones.get('ratelimits').size, 1)
  const tras = await instanciaB.comprobarLimite('k', opciones)
  assert.equal(tras.ok, true)
  assert.equal((await instanciaB.comprobarLimite('k', opciones)).ok, false)
})

test('la clave no se guarda en claro: ni IP, ni correo, ni token', async () => {
  await instanciaA.comprobarLimite('destino:ana@example.com')
  await instanciaA.comprobarLimite('confirmacion:9.9.9.9')
  const ids = [...estado.colecciones.get('ratelimits').keys()]
  for (const id of ids) assert.match(id, /^[0-9a-f]{64}$/)
})

test('si Mongo falla, el contador RECHAZA (no abre la puerta) y no filtra la clave al log', async () => {
  estado.falloMongo = new Error('Mongo caído')
  const lineas = []
  mock.method(console, 'error', (...args) => lineas.push(args.join(' ')))
  const r = await instanciaA.comprobarLimite('destino:ana@example.com')
  assert.equal(r.ok, false)
  assert.ok(r.reintentarEn > 0)
  assert.ok(lineas.length > 0)
  assert.ok(lineas.every((l) => !l.includes('ana@example.com')))
  mock.restoreAll()
})

test('con Mongo caído el formulario responde 429 y no guarda nada', async () => {
  estado.falloMongo = new Error('Mongo caído')
  mock.method(console, 'error', () => {})
  const respuesta = await enviarContacto(
    new Request('https://always.test/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '4.4.4.4' },
      body: JSON.stringify({ name: 'Ana', email: 'ana@example.com', message: 'Hola' }),
    }),
  )
  assert.equal(respuesta.status, 429)
  assert.ok(Number(respuesta.headers.get('Retry-After')) > 0)
  assert.equal(estado.creados.length, 0)
  mock.restoreAll()
})

test('con Mongo caído la confirmación muestra la página «limite»', async () => {
  estado.falloMongo = new Error('Mongo caído')
  mock.method(console, 'error', () => {})
  const respuesta = await comprobarEnlace(
    new Request('https://always.test/api/contact/confirm?token=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
      headers: { 'x-forwarded-for': '5.5.5.5' },
    }),
  )
  assert.match(respuesta.headers.get('location'), /estado=limite/)
  mock.restoreAll()
})

test('si el índice TTL no se puede crear, se falla cerrado: no se cuenta y el motivo se registra una vez', async () => {
  estado.falloIndice = new Error('sin permisos')
  const errores = []
  const original = console.error
  console.error = (...args) => errores.push(args.join(' '))
  try {
    const arranque = await import('../lib/rate-limit.js?instancia=sin-indice')
    const a = await arranque.comprobarLimite('contacto:9.9.9.9', { limite: 5 })
    const b = await arranque.comprobarLimite('contacto:9.9.9.9', { limite: 5 })
    for (const r of [a, b]) {
      assert.equal(r.ok, false)
      assert.equal(r.fallo, true)
      assert.ok(r.reintentarEn > 0)
    }
    assert.equal(errores.filter((e) => /index error/.test(e)).length, 1, 'el motivo, una sola vez')
  } finally {
    console.error = original
  }
  const coleccion = estado.colecciones.get('ratelimits')
  assert.ok(!coleccion || coleccion.size === 0, 'no se inserta ningún contador sin caducidad')
})
