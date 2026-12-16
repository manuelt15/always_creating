import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarConfig, cabecerasFinales } from './soporte/cabeceras-next.mjs'

const resuelto = await cargarConfig('produccion')
const { reglas } = resuelto
// Cabeceras finales de la home con el matcher real de Next.
const cabeceras = cabecerasFinales(resuelto, '/')

test('las cabeceras se aplican a todas las rutas, no solo a la home', () => {
  assert.equal(reglas[0].source, '/(.*)')
  for (const ruta of ['/lab/hermes-controller', '/api/contact', '/prototipos/hermes-controller/index.html']) {
    const c = cabecerasFinales(resuelto, ruta)
    assert.equal(c['x-content-type-options'], 'nosniff', ruta)
    assert.ok(c['x-frame-options'], ruta)
    assert.ok(c['content-security-policy'], ruta)
  }
})

test('todas las respuestas llevan las cabeceras de seguridad', () => {
  assert.ok(reglas.length > 0)
  assert.equal(cabeceras['x-content-type-options'], 'nosniff')
  assert.equal(cabeceras['x-frame-options'], 'DENY')
  assert.equal(cabeceras['referrer-policy'], 'strict-origin-when-cross-origin')
  assert.match(cabeceras['strict-transport-security'], /max-age=\d{7,}/)
  assert.match(cabeceras['strict-transport-security'], /includeSubDomains/)
  assert.match(cabeceras['permissions-policy'], /camera=\(\)/)
  assert.match(cabeceras['permissions-policy'], /geolocation=\(\)/)
})

test('la CSP cierra el marco y limita los orígenes', () => {
  const csp = cabeceras['content-security-policy']
  assert.match(csp, /default-src 'self'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /form-action 'self'/)
})

test('la CSP no admite eval ni orígenes externos en los scripts', () => {
  const csp = cabeceras['content-security-policy']
  const scriptSrc = csp
    .split(';')
    .map((directiva) => directiva.trim())
    .find((directiva) => directiva.startsWith('script-src'))
  assert.ok(scriptSrc, 'la CSP tiene que declarar script-src')
  assert.doesNotMatch(scriptSrc, /unsafe-eval/)
  assert.doesNotMatch(scriptSrc, /https?:\/\//)
})

test('en desarrollo no se impone la CSP, que rompería el HMR', async () => {
  process.env.NODE_ENV = 'development'
  const desarrollo = (await import('../next.config.mjs?desarrollo')).default
  const reglasDesarrollo = await desarrollo.headers()
  const claves = reglasDesarrollo.flatMap((regla) => regla.headers).map((h) => h.key.toLowerCase())
  assert.doesNotMatch(claves.join(','), /content-security-policy/)
})
