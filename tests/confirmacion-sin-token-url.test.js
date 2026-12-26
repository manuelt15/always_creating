// El código del enlace no se queda en la dirección de la pantalla: viaja en una cookie breve.
// Se ejecutan la ruta real y la página real, con un tarro de cookies que hace de navegador.
process.env.AC_ESPIA_ENTREGA = '1'

const { test, beforeEach, afterEach, mock } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { createHash } = await import('node:crypto')
const { NextRequest } = await import('next/server.js')
const { GET, POST } = await import('../app/api/contact/confirm/route.js')
const { reiniciarLimites } = await import('../lib/rate-limit.js')
const tokens = await import('../lib/token-confirmacion.js')
const { reiniciar, estado } = await import('./dobles/estado.mjs')
const { cargar, require } = await import('./soporte/jsx.mjs')
const { cargarConfig, cabecerasFinales } = await import('./soporte/cabeceras-next.mjs')
const { renderToStaticMarkup } = require('react-dom/server')

const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTRO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const BASE = 'https://always.test'
const PENDIENTE = `${BASE}/confirmacion?estado=pendiente`
const VUELVE = 'Vuelve a abrir el enlace del correo en este navegador para confirmar.'

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
  mock.timers.enable({ apis: ['Date'], now: Date.now() })
  estado.modeloVivo = true
  fila()
})

afterEach(() => {
  mock.timers.reset()
  mock.restoreAll()
})

function fila(cambios = {}, token = TOKEN) {
  estado.doc = {
    _id: 'm1',
    tokenHash: createHash('sha256').update(token).digest('hex'),
    token: null,
    confirmado: false,
    createdAt: new Date(Date.now() - 60_000),
    name: 'Ana',
    email: 'ana@example.com',
    message: 'Hola',
    kind: 'idea',
    ...cambios,
  }
}

// Todas las respuestas de la API pasan por aquí: ninguna se guarda ni manda referencia.
function revisada(respuesta) {
  assert.equal(respuesta.status, 303)
  assert.doesNotMatch(respuesta.headers.get('location'), new RegExp(`${TOKEN}|${OTRO}`))
  assert.equal(respuesta.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(respuesta.headers.get('cache-control'), 'no-store')
  return respuesta
}

function navegador() {
  const tarro = new Map()
  const vivas = () => [...tarro].filter(([, c]) => c.expira > Date.now())
  const cabecera = () => vivas().map(([nombre, c]) => `${nombre}=${c.valor}`).join('; ')
  const guardar = (respuesta) => {
    for (const linea of respuesta.headers.getSetCookie()) {
      const [par] = linea.split('; ')
      const nombre = par.slice(0, par.indexOf('='))
      const segundos = Number(linea.match(/Max-Age=(\d+)/)[1])
      if (segundos === 0) tarro.delete(nombre)
      else tarro.set(nombre, { valor: par.slice(nombre.length + 1), expira: Date.now() + segundos * 1000 })
    }
    return respuesta
  }
  const peticion = (ruta, opciones = {}) =>
    new NextRequest(new URL(ruta, BASE), {
      ...opciones,
      headers: { ...opciones.headers, ...(cabecera() ? { cookie: cabecera() } : {}) },
    })
  return {
    cabecera,
    abrir: async (token = TOKEN) => guardar(revisada(await GET(peticion(`/api/contact/confirm?token=${token}`)))),
    enviar: async (campos) =>
      guardar(revisada(await POST(peticion('/api/contact/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(campos).toString(),
      })))),
    async pantalla(searchParams = { estado: 'pendiente' }) {
      const Pagina = await cargar('app/confirmacion/page.js', {
        '@/components/Navbar': () => null,
        '@/components/Footer': () => null,
        '@/lib/token-confirmacion': tokens,
        '@/lib/confirmacion-navegador': await import('../lib/confirmacion-navegador.js').catch(() => ({})),
        'next/headers': { cookies: async () => peticion('/confirmacion').cookies },
      })
      return renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(searchParams) }))
    },
  }
}

// Lo que mandaría el navegador sin JavaScript: los campos ocultos del formulario.
function formulario(html) {
  const etiqueta = html.match(/<form\b[^>]*>/)?.[0] ?? ''
  assert.match(etiqueta, /\saction="\/api\/contact\/confirm"/)
  assert.match(etiqueta, /\smethod="post"/)
  return Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  )
}

function sinEfectos() {
  assert.equal(estado.actualizacionesAtomica.length, 0, 'no reclama')
  assert.equal(estado.actualizaciones.length, 0, 'no escribe')
  assert.equal(estado.entregas.length, 0, 'no envía')
}

test('el GET válido redirige sin el código y lo deja en una cookie breve', async () => {
  const respuesta = await navegador().abrir()
  assert.equal(respuesta.headers.get('location'), PENDIENTE)

  const cookies = respuesta.headers.getSetCookie()
  assert.equal(cookies.length, 1)
  const [par, ...atributos] = cookies[0].split('; ')
  const valor = par.match(new RegExp(`^ac_confirmacion=${TOKEN}\\.(${UUID})$`))
  assert.ok(valor, par)
  assert.notEqual(valor[1], TOKEN)
  const nombres = atributos.map((a) => a.toLowerCase()).filter((a) => !a.startsWith('expires='))
  assert.deepEqual(nombres.sort(), ['httponly', 'max-age=600', 'path=/', 'samesite=lax', 'secure'])
  sinEfectos()
})

test('la cookie no dura más que el enlace; con menos de un segundo no se emite', async () => {
  fila({ createdAt: new Date(Date.now() - tokens.VIDA_TOKEN_MS + 90_500) })
  assert.match((await navegador().abrir()).headers.getSetCookie()[0], /Max-Age=90;/)

  fila({ createdAt: new Date(Date.now() - tokens.VIDA_TOKEN_MS + 900) })
  const respuesta = await navegador().abrir()
  assert.equal(respuesta.headers.get('location'), `${BASE}/confirmacion?estado=invalido`)
  assert.deepEqual(respuesta.headers.getSetCookie(), [])
})

test('la cookie es Secure en HTTPS y siempre en producción', async () => {
  const cookieDe = async () =>
    (await GET(new NextRequest(`http://localhost/api/contact/confirm?token=${TOKEN}`))).headers.getSetCookie()[0]
  assert.doesNotMatch(await cookieDe(), /Secure/)

  const previo = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    assert.match(await cookieDe(), /; Secure/)
  } finally {
    if (previo === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previo
  }
})

const SIN_COOKIE = [
  ['código mal formado', 'invalido', () => {}, 'no-es-un-uuid'],
  ['vencido', 'invalido', () => fila({ createdAt: new Date(Date.now() - 8 * 86_400_000) })],
  ['no reclamable', 'usado', () => fila({ confirmado: true })],
  ['con error', 'error', () => { estado.falloFindOne = new Error('fallo'); mock.method(console, 'error', () => {}) }],
]

for (const [caso, esperado, preparar, token] of SIN_COOKIE) {
  test(`un GET ${caso} no crea cookie ni refleja el código`, async () => {
    preparar()
    const respuesta = await navegador().abrir(token)
    assert.equal(respuesta.headers.get('location'), `${BASE}/confirmacion?estado=${esperado}`)
    assert.deepEqual(respuesta.headers.getSetCookie(), [])
    sinEfectos()
  })
}

test('un GET o un POST limitados no crean cookie', async () => {
  const persona = navegador()
  for (let i = 0; i < 10; i += 1) await navegador().abrir()
  const get = await persona.abrir()
  assert.equal(get.headers.get('location'), `${BASE}/confirmacion?estado=limite`)
  assert.deepEqual(get.headers.getSetCookie(), [])
  for (let i = 0; i < 10; i += 1) await persona.enviar({})
  const post = await persona.enviar({})
  assert.equal(post.headers.get('location'), `${BASE}/confirmacion?estado=limite`)
  assert.deepEqual(post.headers.getSetCookie(), [])
})

test('sin JavaScript se confirma una sola vez y el código no vuelve a aparecer', async () => {
  const persona = navegador()
  await persona.abrir()
  const html = await persona.pantalla()
  assert.ok(!html.includes(TOKEN), 'el código no sale en la página')
  const campos = formulario(html)
  assert.deepEqual(Object.keys(campos), ['intento'])
  assert.ok(persona.cabecera().endsWith(`.${campos.intento}`))

  const respuesta = await persona.enviar(campos)
  assert.equal(respuesta.headers.get('location'), `${BASE}/confirmacion?estado=ok`)
  assert.equal(estado.actualizacionesAtomica.length, 1)
  assert.equal(estado.entregas.length, 1)

  const [borrado] = respuesta.headers.getSetCookie()
  assert.match(borrado, /^ac_confirmacion=;/)
  for (const atributo of [/Max-Age=0/, /Path=\//, /HttpOnly/, /SameSite=lax/i, /Secure/]) assert.match(borrado, atributo)
  assert.doesNotMatch(borrado, /Domain=/)
  assert.equal(persona.cabecera(), '')

  const otraVez = await persona.abrir()
  assert.equal(otraVez.headers.get('location'), `${BASE}/confirmacion?estado=usado`)
  assert.equal(estado.entregas.length, 1)
})

// Ninguno de estos llega a consultar mensajes ni gasta el cupo del código.
async function rechazado(persona, campos) {
  const consultas = estado.consultas.length
  const cubos = estado.colecciones.get('ratelimits')
  const previos = new Set(cubos.keys())
  const respuesta = await persona.enviar(campos)
  assert.equal(respuesta.headers.get('location'), `${BASE}/confirmacion?estado=invalido`)
  assert.equal(estado.consultas.length, consultas)
  const delToken = createHash('sha256').update(`confirmacion-token:${TOKEN}`).digest('hex')
  assert.ok(previos.has(delToken) || !cubos.has(delToken))
  sinEfectos()
}

test('sin cookie, o con el identificador sin su cookie, no se reclama ni se envía', async () => {
  const persona = navegador()
  await persona.abrir()
  const campos = formulario(await persona.pantalla())
  await rechazado(navegador(), campos)
  await rechazado(navegador(), {})
})

test('con la cookie caducada no se confirma', async () => {
  const persona = navegador()
  await persona.abrir()
  const campos = formulario(await persona.pantalla())
  mock.timers.tick(601_000)
  await rechazado(persona, campos)
})

test('una cookie mal formada no confirma ni pinta el botón', async () => {
  const intento = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  for (const valor of ['', TOKEN, `${TOKEN}.`, `.${intento}`, `x.${intento}`, `${TOKEN}.x`, `${TOKEN}.${intento}.x`]) {
    const respuesta = await POST(new NextRequest(`${BASE}/api/contact/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ac_confirmacion=${valor}` },
      body: new URLSearchParams({ intento: valor.split('.')[1] ?? intento }).toString(),
    }))
    assert.equal(revisada(respuesta).headers.get('location'), `${BASE}/confirmacion?estado=invalido`, valor)
    await reiniciarLimites()
  }
  sinEfectos()
})

test('al abrir otro enlace en el mismo navegador, el formulario anterior ya no confirma', async () => {
  const persona = navegador()
  await persona.abrir()
  const campos = formulario(await persona.pantalla())
  fila({ _id: 'm2' }, OTRO)
  await persona.abrir(OTRO)
  await rechazado(persona, campos)
})

test('el campo antiguo «token» no sirve como alternativa', async () => {
  const persona = navegador()
  await rechazado(persona, { token: TOKEN })
  await persona.abrir()
  await rechazado(persona, { token: TOKEN })
})

test('la pantalla pendiente sin cookie no pinta el botón y explica cómo seguir', async () => {
  for (const searchParams of [{ estado: 'pendiente' }, { estado: 'pendiente', token: TOKEN }]) {
    const html = await navegador().pantalla(searchParams)
    assert.doesNotMatch(html, /<form|<button/)
    assert.ok(!html.includes(TOKEN))
    assert.ok(html.includes(`>${VUELVE}<`))
  }
  assert.ok((await navegador().pantalla({ estado: 'invalido' })).includes(`>${VUELVE}<`))
  assert.ok(!(await navegador().pantalla({ estado: 'usado' })).includes(VUELVE))
})

test('la pantalla y la API salen sin referencia y sin caché; el resto del sitio no cambia', async () => {
  const previo = process.env.NODE_ENV
  const resuelto = await cargarConfig('confirmacion')
  if (previo === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = previo
  for (const ruta of ['/confirmacion', '/api/contact/confirm']) {
    const c = cabecerasFinales(resuelto, ruta)
    assert.equal(c['referrer-policy'], 'no-referrer', ruta)
    assert.equal(c['cache-control'], 'no-store', ruta)
    assert.ok(c['content-security-policy'], ruta)
  }
  const portada = cabecerasFinales(resuelto, '/')
  assert.equal(portada['referrer-policy'], 'strict-origin-when-cross-origin')
  assert.equal(portada['cache-control'], undefined)
})

test('la política de privacidad cuenta la cookie temporal', async () => {
  const Pagina = await cargar('app/privacidad/page.js', {
    '@/components/Navbar': () => null,
    '@/components/Footer': () => null,
  })
  const html = renderToStaticMarkup(Pagina())
  assert.ok(html.includes(
    'Al abrir el enlace de un mensaje, guardamos una cookie temporal durante un máximo de diez minutos para poder confirmarlo.',
  ))
  assert.doesNotMatch(html, /Lo único que se guarda/)
})
