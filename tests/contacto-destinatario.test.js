import { test, beforeEach } from 'node:test'
import { reiniciar } from './dobles/estado.mjs'
import assert from 'node:assert/strict'
import {
  claveDestino,
  comprobarLimite,
  reiniciarLimites,
  LIMITE_POR_DESTINO,
} from '../lib/rate-limit.js'

const UNA_HORA = 60 * 60 * 1000

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

test('la clave de destinatario normaliza espacios y mayúsculas', () => {
  assert.equal(claveDestino('  Ana@Example.COM '), 'destino:ana@example.com')
})

test('el límite por destinatario corta el tercer correo a la misma dirección', async () => {
  const clave = claveDestino('ana@example.com')
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA }
  assert.equal((await comprobarLimite(clave, opciones)).ok, true)
  assert.equal((await comprobarLimite(clave, opciones)).ok, true)
  const cortado = await comprobarLimite(clave, opciones)
  assert.equal(cortado.ok, false)
  assert.ok(cortado.reintentarEn > 0)
})

test('mayúsculas y espacios caen en el mismo cubo de destinatario', async () => {
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA }
  await comprobarLimite(claveDestino('Ana@Example.com'), opciones)
  await comprobarLimite(claveDestino('ana@example.com '), opciones)
  assert.equal((await comprobarLimite(claveDestino('ANA@EXAMPLE.COM'), opciones)).ok, false)
})

// Hallazgo 006: el tope por destinatario no se elude con alias.
test('la etiqueta +algo se quita en cualquier dominio', () => {
  assert.equal(claveDestino('ana+1@gmail.com'), claveDestino('ana+x@gmail.com'))
  assert.equal(claveDestino('ana+1@example.com'), 'destino:ana@example.com')
})

test('los puntos del tramo local se quitan solo en gmail.com y googlemail.com', () => {
  assert.equal(claveDestino('a.n.a@gmail.com'), 'destino:ana@gmail.com')
  assert.equal(claveDestino('a.na+x@googlemail.com'), 'destino:ana@googlemail.com')
  assert.equal(claveDestino('a.na@example.com'), 'destino:a.na@example.com')
  assert.notEqual(claveDestino('a.na@example.com'), claveDestino('ana@example.com'))
})

test('alias de un mismo buzón de Gmail comparten el cubo: el tercero se corta', async () => {
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA }
  assert.equal((await comprobarLimite(claveDestino('ana+1@gmail.com'), opciones)).ok, true)
  assert.equal((await comprobarLimite(claveDestino('a.na+2@gmail.com'), opciones)).ok, true)
  assert.equal((await comprobarLimite(claveDestino('ANA+3@googlemail.com'), opciones)).ok, true, 'googlemail.com es otro dominio')
  assert.equal((await comprobarLimite(claveDestino('a.na+3@gmail.com'), opciones)).ok, false)
})
