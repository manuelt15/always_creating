import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { comprobarLimite, reiniciarLimites, tamanoLimites } from '../lib/rate-limit.js'

beforeEach(() => {
  reiniciarLimites()
})

test('el Map no crece sin cota aunque lleguen miles de claves distintas', () => {
  for (let i = 0; i < 5001; i += 1) comprobarLimite(`ip-${i}`)
  assert.equal(tamanoLimites(), 5000)
})

test('la purga respeta la ventana de cada cubo, no un plazo único', () => {
  mock.timers.enable({ apis: ['Date'] })
  try {
    const opcionesDestino = { limite: 2, ventanaMs: 60 * 60 * 1000 }
    assert.equal(comprobarLimite('destino:ana@example.com', opcionesDestino).ok, true)
    assert.equal(comprobarLimite('destino:ana@example.com', opcionesDestino).ok, true)

    // Quince minutos después se purga lo caducado, pero el cubo de una hora sigue vivo.
    mock.timers.tick(15 * 60 * 1000)
    comprobarLimite('ip:1.1.1.1')
    assert.equal(comprobarLimite('destino:ana@example.com', opcionesDestino).ok, false)
  } finally {
    mock.timers.reset()
  }
})
