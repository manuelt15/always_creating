import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// Resuelve las cabeceras finales de una ruta como lo hace Next: casan todas las reglas
// de headers() cuyo `source` encaja con la ruta y, si repiten clave, gana la última.
const require = createRequire(import.meta.url)
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp')

process.env.NODE_ENV = 'production'
const config = (await import('../next.config.mjs?prototipos')).default
const reglas = await config.headers()

function cabecerasDe(ruta) {
  const finales = {}
  for (const regla of reglas) {
    if (!pathToRegexp(regla.source).test(ruta)) continue
    for (const { key, value } of regla.headers) finales[key.toLowerCase()] = value
  }
  return finales
}

const directiva = (csp, nombre) =>
  csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${nombre} `) || d === nombre)

const PROTOTIPO = '/prototipos/hermes-controller/index.html'

test('el prototipo se puede incrustar desde el propio sitio y solo desde él', () => {
  const c = cabecerasDe(PROTOTIPO)
  assert.equal(c['x-frame-options'], 'SAMEORIGIN')
  assert.equal(directiva(c['content-security-policy'], 'frame-ancestors'), "frame-ancestors 'self'")
})

test('el resto de rutas siguen con DENY y frame-ancestors none', () => {
  for (const ruta of ['/', '/lab/hermes-controller', '/lab', '/api/contact', '/prototiposx/a', '/otro/prototipos/x']) {
    const c = cabecerasDe(ruta)
    assert.equal(c['x-frame-options'], 'DENY', ruta)
    assert.equal(directiva(c['content-security-policy'], 'frame-ancestors'), "frame-ancestors 'none'", ruta)
  }
})

test('en /prototipos solo cambia el marco: el resto de la CSP y las cabeceras no se relajan', () => {
  const general = cabecerasDe('/')
  const proto = cabecerasDe(PROTOTIPO)
  const sinMarco = (csp) => csp.split(';').map((d) => d.trim()).filter((d) => !d.startsWith('frame-ancestors')).join('; ')
  assert.equal(sinMarco(proto['content-security-policy']), sinMarco(general['content-security-policy']))
  for (const k of Object.keys(general)) {
    if (k === 'x-frame-options' || k === 'content-security-policy') continue
    assert.equal(proto[k], general[k], k)
  }
})

test('ninguna ruta abre el marco a un origen externo', () => {
  for (const ruta of ['/', PROTOTIPO, '/lab/hermes-controller']) {
    const c = cabecerasDe(ruta)
    const fa = directiva(c['content-security-policy'], 'frame-ancestors')
    assert.doesNotMatch(fa, /https?:|\*/, ruta)
    assert.notEqual(c['x-frame-options'].toUpperCase().startsWith('ALLOW-FROM'), true)
  }
})
