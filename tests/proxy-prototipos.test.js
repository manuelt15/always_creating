import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { NextRequest } from 'next/server'
import { proxy, config } from '../proxy.js'
import { directiva } from './soporte/cabeceras-next.mjs'

// En local `caseSensitiveRoutes` enmascara el fallo, y en Vercel no se respeta. Por eso estos
// tests ejercitan el proxy directamente, sin pasar por las reglas de headers().
const require = createRequire(import.meta.url)
const { getPathMatch } = require('next/dist/shared/lib/router/utils/path-match')

const llamar = (ruta) => proxy(new NextRequest(`https://always.test${ruta}`))

test('la ruta literal en minúsculas pasa al sitio sin tocarse', () => {
  for (const ruta of ['/prototipos/hermes-controller/index.html', '/prototipos/a/b', '/prototipos', '/prototipos/']) {
    const r = llamar(ruta)
    assert.equal(r.status, 200, ruta)
    assert.equal(r.headers.get('x-middleware-next'), '1', ruta)
    assert.equal(r.headers.get('x-frame-options'), null, ruta)
  }
})

test('cualquier otra grafía responde 404 con DENY y frame-ancestors none', () => {
  for (const ruta of [
    '/PROTOTIPOS/hermes-controller/index.html',
    '/Prototipos/hermes-controller/index.html',
    '/prototipoS/hermes-controller/index.html',
    '/PROTOTIPOS/hermes-controller/',
    '/PROTOTIPOS',
  ]) {
    const r = llamar(ruta)
    assert.equal(r.status, 404, ruta)
    assert.equal(r.headers.get('x-frame-options'), 'DENY', ruta)
    assert.equal(directiva(r.headers.get('content-security-policy'), 'frame-ancestors'), "frame-ancestors 'none'", ruta)
  }
})

test('el 404 del proxy cierra la CSP por defecto, no deja adivinar el tipo y se sirve como texto', () => {
  const r = llamar('/PROTOTIPOS/hermes-controller/index.html')
  assert.equal(r.status, 404)
  assert.equal(r.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(directiva(r.headers.get('content-security-policy'), 'default-src'), "default-src 'none'")
})

test('el matcher alcanza /prototipos en cualquier grafía, con y sin distinguir mayúsculas, y nada más', () => {
  const [fuente] = config.matcher
  for (const sensible of [true, false]) {
    const casa = getPathMatch(fuente, { strict: true, removeUnnamedParams: true, sensitive: sensible })
    for (const ruta of ['/prototipos/x/index.html', '/PROTOTIPOS/x/index.html', '/Prototipos/x', '/PROTOTIPOS', '/prototipos']) {
      assert.ok(casa(ruta), `${ruta} (sensible=${sensible})`)
    }
    for (const ruta of ['/', '/lab/hermes-controller', '/api/contact', '/prototiposx/a', '/otro/prototipos/x']) {
      assert.ok(!casa(ruta), `${ruta} (sensible=${sensible})`)
    }
  }
})
