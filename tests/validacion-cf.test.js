// Hallazgo 008: limpiarTexto quita toda la categoría Unicode Cf, no solo cinco puntos.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { limpiarTexto, validateContact } from '../lib/validation.js'
import { POST } from '../app/api/contact/route.js'
import { reiniciarLimites } from '../lib/rate-limit.js'
import { reiniciar, estado } from './dobles/estado.mjs'

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

const GUION_BLANDO = '\u00AD'
const OVERRIDE_BIDI = '\u202E'
const AISLAMIENTO = '\u2066'

test('un nombre hecho solo de U+00AD, U+202E y U+2066 no pasa', () => {
  const r = validateContact({
    name: GUION_BLANDO + OVERRIDE_BIDI + AISLAMIENTO,
    email: 'ana@example.com',
    message: 'Hola',
  })
  assert.equal(r.ok, false)
  assert.equal(r.error, 'Name is required')
})

test('un mensaje hecho solo de esos invisibles no pasa', () => {
  const r = validateContact({
    name: 'Ana',
    email: 'ana@example.com',
    message: AISLAMIENTO + GUION_BLANDO + OVERRIDE_BIDI,
  })
  assert.equal(r.ok, false)
  assert.equal(r.error, 'Message is required')
})

test('limpiarTexto quita muestras de toda la categoría Cf', () => {
  const muestras = ['\u00AD', '\u180E', '\u200E', '\u200F', '\u202A', '\u202D', '\u202E', '\u2061', '\u2064', '\u2066', '\u2069', '\uFEFF']
  for (const c of muestras) {
    assert.equal(limpiarTexto(`a${c}b`), 'ab', `U+${c.codePointAt(0).toString(16)}`)
  }
})

test('no toca los controles ni los saltos de línea: el mensaje puede llevar párrafos', () => {
  assert.equal(limpiarTexto('uno\ndos\r\n\ttres'), 'uno\ndos\r\n\ttres')
})

test('en la ruta, un texto con invisibles dentro se guarda sin ellos y conserva sus párrafos', async () => {
  const respuesta = await POST(
    new Request('https://always.test/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.1.1.1' },
      body: JSON.stringify({
        name: `A${GUION_BLANDO}n${OVERRIDE_BIDI}a`,
        email: 'ana@example.com',
        message: `Ho${AISLAMIENTO}la\n\nsegundo párrafo`,
      }),
    }),
  )
  assert.equal(respuesta.status, 201)
  const guardado = estado.creados[0].datos
  assert.equal(guardado.name, 'Ana')
  assert.equal(guardado.message, 'Hola\n\nsegundo párrafo')
})
