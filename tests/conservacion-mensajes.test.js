import { test } from 'node:test'
import assert from 'node:assert/strict'
import ContactMessage from '../lib/models/ContactMessage.js'
import {
  vencimientoMensaje,
  mensajeVencido,
  MESES_CONSERVACION,
} from '../lib/conservacion-mensajes.js'

const ahora = new Date('2026-11-30T12:00:00Z')

const mesesAtras = (meses) => {
  const fecha = new Date(ahora)
  fecha.setUTCMonth(fecha.getUTCMonth() - meses)
  return fecha
}

test('los mensajes se conservan doce meses', () => {
  assert.equal(MESES_CONSERVACION, 12)
})

test('el vencimiento son doce meses después de la recepción', () => {
  assert.equal(
    vencimientoMensaje(new Date('2026-01-15T09:30:00Z')).toISOString(),
    '2027-01-15T09:30:00.000Z',
  )
})

test('un mensaje de hace 11 meses no está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(11), ahora), false)
})

test('un mensaje de hace 13 meses está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(13), ahora), true)
})

test('sin fecha de creación no hay vencimiento', () => {
  assert.equal(vencimientoMensaje(null), null)
  assert.equal(mensajeVencido(null, ahora), false)
})

test('el modelo declara el vencimiento con índice TTL de expireAfterSeconds 0', () => {
  const esquema = ContactMessage.schema
  assert.equal(esquema.path('vencimiento').instance, 'Date')
  assert.equal(esquema.path('token').options.required, true)
  assert.equal(esquema.path('confirmado').defaultValue, false)

  const ttl = esquema
    .indexes()
    .find(([campos, opciones]) => campos.vencimiento === 1 && opciones.expireAfterSeconds === 0)
  assert.ok(ttl, 'el esquema tiene que declarar el índice TTL con expireAfterSeconds 0')
})
