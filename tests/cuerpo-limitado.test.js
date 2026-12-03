import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leerCuerpoLimitado, CuerpoDemasiadoGrande } from '../app/api/contact/cuerpo.js'

const codificar = (texto) => new TextEncoder().encode(texto)

// Lector falso que apunta lo que hace el código con él: si cancela el flujo, si suelta
// el lock y cuántos trozos llega a leer. Es observable, a diferencia de un ReadableStream.
function peticion({ trozos = [], contentLength } = {}) {
  const visto = { cancelado: 0, liberado: 0, lecturas: 0, abierto: 0 }
  let siguiente = 0
  const lector = {
    async read() {
      visto.lecturas += 1
      if (siguiente >= trozos.length) return { done: true, value: undefined }
      const value = trozos[siguiente]
      siguiente += 1
      return { done: false, value }
    },
    async cancel() {
      visto.cancelado += 1
    },
    releaseLock() {
      visto.liberado += 1
    },
  }
  const headers = new Headers()
  if (contentLength !== undefined) headers.set('content-length', String(contentLength))

  return {
    headers,
    body: {
      getReader() {
        visto.abierto += 1
        return lector
      },
    },
    visto,
  }
}

test('lee y decodifica un cuerpo pequeño', async () => {
  assert.equal(await leerCuerpoLimitado(peticion({ trozos: [codificar('hola, ñ')] }), 10_000), 'hola, ñ')
})

test('junta todos los trozos, también un carácter partido entre dos', async () => {
  const completo = codificar('hola, ñ')
  const primero = completo.slice(0, completo.length - 1)
  const segundo = completo.slice(completo.length - 1)
  assert.equal(
    await leerCuerpoLimitado(peticion({ trozos: [primero, segundo] }), 10_000),
    'hola, ñ',
  )
})

test('mide bytes, no unidades UTF-16: 6.000 eñes no caben en 10.000 bytes', async () => {
  const texto = 'ñ'.repeat(6000) // 6.000 caracteres, 12.000 bytes
  assert.ok(texto.length < 10_000)
  await assert.rejects(
    leerCuerpoLimitado(peticion({ trozos: [codificar(texto)] }), 10_000),
    CuerpoDemasiadoGrande,
  )
})

test('el tope es inclusivo: 10.000 bytes exactos pasan, también con content-length', async () => {
  const texto = 'ñ'.repeat(5000)
  const bytes = codificar(texto)
  assert.equal(bytes.byteLength, 10_000)
  assert.equal(
    await leerCuerpoLimitado(peticion({ trozos: [bytes], contentLength: 10_000 }), 10_000),
    texto,
  )
})

test('al pasarse cancela el flujo y deja de leer', async () => {
  const trozos = Array.from({ length: 20 }, () => new Uint8Array(4096))
  const request = peticion({ trozos })
  await assert.rejects(leerCuerpoLimitado(request, 10_000), CuerpoDemasiadoGrande)
  assert.equal(request.visto.cancelado, 1)
  assert.ok(request.visto.lecturas <= 4, `se leyó de más (${request.visto.lecturas} trozos)`)
})

test('suelta el lock del lector al terminar', async () => {
  const request = peticion({ trozos: [codificar('hola')] })
  assert.equal(await leerCuerpoLimitado(request, 10_000), 'hola')
  assert.equal(request.visto.liberado, 1)
})

test('sin cuerpo devuelve vacío en vez de reventar', async () => {
  assert.equal(await leerCuerpoLimitado({ headers: new Headers(), body: null }, 10_000), '')
})

test('si content-length ya pasa del tope, no abre el cuerpo', async () => {
  let abierto = false
  const cuerpo = {
    getReader() {
      abierto = true
      throw new Error('no se debería abrir el cuerpo')
    },
  }
  const request = { headers: new Headers({ 'content-length': '99999' }), body: cuerpo }
  await assert.rejects(leerCuerpoLimitado(request, 10_000), CuerpoDemasiadoGrande)
  assert.equal(abierto, false)
})
