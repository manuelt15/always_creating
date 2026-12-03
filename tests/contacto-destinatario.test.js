import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  claveDestino,
  comprobarLimite,
  reiniciarLimites,
  LIMITE_POR_DESTINO,
} from '../lib/rate-limit.js'

const UNA_HORA = 60 * 60 * 1000

test('la clave de destinatario normaliza espacios y mayúsculas', () => {
  assert.equal(claveDestino('  Ana@Example.COM '), 'destino:ana@example.com')
})

test('el límite por destinatario corta el tercer correo a la misma dirección', () => {
  reiniciarLimites()
  const clave = claveDestino('ana@example.com')
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA }
  assert.equal(comprobarLimite(clave, opciones).ok, true)
  assert.equal(comprobarLimite(clave, opciones).ok, true)
  const cortado = comprobarLimite(clave, opciones)
  assert.equal(cortado.ok, false)
  assert.ok(cortado.reintentarEn > 0)
})

test('mayúsculas y espacios caen en el mismo cubo de destinatario', () => {
  reiniciarLimites()
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA }
  comprobarLimite(claveDestino('Ana@Example.com'), opciones)
  comprobarLimite(claveDestino('ana@example.com '), opciones)
  assert.equal(comprobarLimite(claveDestino('ANA@EXAMPLE.COM'), opciones).ok, false)
})
