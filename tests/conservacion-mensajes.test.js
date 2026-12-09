import { test } from 'node:test'
import assert from 'node:assert/strict'
import ContactMessage from '../lib/models/ContactMessage.js'
import {
  vencimientoMensaje,
  mensajeVencido,
  MESES_CONSERVACION,
} from '../lib/conservacion-mensajes.js'
import { VIDA_TOKEN_MS } from '../lib/token-confirmacion.js'

const ahora = new Date('2026-11-30T12:00:00Z')

const mesesAtras = (meses) => {
  const fecha = new Date(ahora)
  fecha.setUTCMonth(fecha.getUTCMonth() - meses)
  return fecha
}

test('los mensajes se conservan doce meses', () => {
  assert.equal(MESES_CONSERVACION, 12)
})

test('el vencimiento de un mensaje confirmado son doce meses después de la recepción', () => {
  assert.equal(
    vencimientoMensaje(new Date('2026-01-15T09:30:00Z'), true).toISOString(),
    '2027-01-15T09:30:00.000Z',
  )
})

test('el vencimiento de un mensaje sin confirmar son 7 días: lo que dura el enlace', () => {
  const creado = new Date('2026-01-15T09:30:00Z')
  assert.equal(vencimientoMensaje(creado, false).toISOString(), '2026-01-22T09:30:00.000Z')
  assert.equal(
    vencimientoMensaje(creado, false).getTime() - creado.getTime(),
    VIDA_TOKEN_MS,
  )
})

test('sin indicar el estado, el vencimiento es el corto (nunca 12 meses por olvido)', () => {
  const creado = new Date('2026-01-15T09:30:00Z')
  assert.equal(vencimientoMensaje(creado).getTime(), vencimientoMensaje(creado, false).getTime())
})

test('un mensaje sin confirmar de hace 8 días está vencido; confirmado, no', () => {
  const hace8Dias = new Date(ahora.getTime() - 8 * 24 * 60 * 60 * 1000)
  assert.equal(mensajeVencido(hace8Dias, ahora, false), true)
  assert.equal(mensajeVencido(hace8Dias, ahora, true), false)
})

test('un mensaje confirmado de hace 11 meses no está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(11), ahora, true), false)
})

test('un mensaje de hace 13 meses está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(13), ahora, true), true)
})

test('sin fecha de creación no hay vencimiento', () => {
  assert.equal(vencimientoMensaje(null), null)
  assert.equal(mensajeVencido(null, ahora), false)
})

test('el modelo declara el vencimiento con índice TTL de expireAfterSeconds 0', () => {
  const esquema = ContactMessage.schema
  assert.equal(esquema.path('vencimiento').instance, 'Date')
  assert.equal(esquema.path('tokenHash').options.required, true)
  assert.equal(esquema.path('token').options.required, undefined)
  assert.equal(esquema.path('confirmado').defaultValue, false)

  const ttl = esquema
    .indexes()
    .find(([campos, opciones]) => campos.vencimiento === 1 && opciones.expireAfterSeconds === 0)
  assert.ok(ttl, 'el esquema tiene que declarar el índice TTL con expireAfterSeconds 0')
})

test('el modelo indexa tokenHash, que es por lo que se busca', () => {
  const indexado = ContactMessage.schema
    .indexes()
    .some(([campos]) => campos.tokenHash === 1)
  assert.ok(indexado, 'tokenHash tiene que tener índice')
})
