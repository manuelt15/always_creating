import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarConfig, cabecerasFinales, directiva } from './soporte/cabeceras-next.mjs'

// Las cabeceras finales se resuelven con el matcher real de Next (ver el soporte), no con
// una reimplementación: así los tests ven lo mismo que `next start`.
const resuelto = await cargarConfig('prototipos')
const cabecerasDe = (ruta) => cabecerasFinales(resuelto, ruta)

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

test('solo la ruta literal en minúsculas /prototipos/ recibe la excepción; el resto del límite, no', () => {
  const variantes = [
    '/PROTOTIPOS/hermes-controller/index.html',
    '/Prototipos/hermes-controller/index.html',
    '/prototipoS/hermes-controller/index.html',
    '/prototipos-algo/hermes-controller/index.html',
    '/prototiposx/index.html',
    '/%70rototipos/hermes-controller/index.html',
    '/prototipos%2Fhermes-controller/index.html',
    '/prototipos%2fhermes-controller/index.html',
    '/otro/prototipos/hermes-controller/index.html',
  ]
  for (const ruta of variantes) {
    const c = cabecerasDe(ruta)
    assert.equal(c['x-frame-options'], 'DENY', ruta)
    assert.equal(directiva(c['content-security-policy'], 'frame-ancestors'), "frame-ancestors 'none'", ruta)
  }
})

test('el subárbol literal /prototipos/ y su raíz sí reciben la excepción', () => {
  for (const ruta of ['/prototipos/hermes-controller/index.html', '/prototipos/hermes-controller/assets/index.js', '/prototipos/a/b/c']) {
    const c = cabecerasDe(ruta)
    assert.equal(c['x-frame-options'], 'SAMEORIGIN', ruta)
    assert.equal(directiva(c['content-security-policy'], 'frame-ancestors'), "frame-ancestors 'self'", ruta)
  }
})
