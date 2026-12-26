// El formulario no se puede enviar hasta que React lo tiene montado: un envío nativo usaría GET
// y dejaría nombre, correo y mensaje en la dirección. Se ejecuta el componente real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargar, require } from './soporte/jsx.mjs'
import * as validacion from '../lib/validation.js'
import * as registro from '../lib/experiments.js'

const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const AVISO = 'Activa JavaScript para poder enviar el mensaje'
const VARIANTES = [
  { nombre: 'portada', props: {}, kind: 'idea', about: '' },
  { nombre: 'diálogo', props: { initialAbout: 'campo-dither', hideAbout: true }, kind: 'comment', about: 'campo-dither' },
]

for (const { nombre, props } of VARIANTES) {
  test(`HTML inicial de ${nombre}: POST, controles deshabilitados y aviso sin JavaScript fuera`, async () => {
    const ContactForm = await cargar('components/ContactForm.jsx', { '@/lib/validation': validacion })
    const html = renderToStaticMarkup(
      createElement(ContactForm, { experiments: registro.EXPERIMENTS, ...props }),
    )
    assert.match(html.match(/<form\b[^>]*>/)[0], /\smethod="post"/)

    const bloque = html.match(/<fieldset\b([^>]*)>[\s\S]*<\/fieldset>/)
    assert.ok(bloque, 'los controles van dentro de un fieldset')
    assert.match(bloque[1], /\sdisabled=""/)
    for (const campo of ['name', 'email', 'message']) {
      assert.ok(bloque[0].includes(`name="${campo}"`), campo)
    }
    assert.match(bloque[0], /<button[^>]*type="submit"/)

    const fuera = html.replace(bloque[0], '')
    assert.doesNotMatch(fuera, /<(input|textarea|select|button)\b/, 'ningún control queda fuera')
    assert.ok(fuera.includes('<noscript>'), 'hay aviso sin JavaScript')
    assert.ok(fuera.match(/<noscript>[\s\S]*<\/noscript>/)[0].includes(`>${AVISO}<`))
  })
}

// Arnés mínimo de hooks: ejecuta el componente real, guarda su estado entre pintados y lanza
// los efectos solo cuando la prueba lo pide, como hace React tras montar.
async function montar(props) {
  const celdas = []
  const efectos = []
  let cursor = 0
  const celda = (inicial) => {
    const i = cursor++
    if (!(i in celdas)) celdas[i] = inicial()
    return [i, celdas[i]]
  }
  const react = {
    useState: (inicial) => {
      const [i, valor] = celda(() => inicial)
      return [valor, (nuevo) => { celdas[i] = typeof nuevo === 'function' ? nuevo(celdas[i]) : nuevo }]
    },
    useRef: (inicial) => celda(() => ({ current: inicial }))[1],
    useId: () => 'propio',
    useEffect: (efecto, deps) => {
      const [i, previo] = celda(() => ({ deps: null }))
      if (previo.deps === null || deps.some((d, j) => d !== previo.deps[j])) {
        efectos.push(efecto)
        celdas[i] = { deps }
      }
    },
  }
  const ContactForm = await cargar('components/ContactForm.jsx', { react, '@/lib/validation': validacion })

  const recorrer = (nodo, salida) => {
    if (Array.isArray(nodo)) nodo.forEach((hijo) => recorrer(hijo, salida))
    else if (nodo?.props) {
      salida.push(nodo)
      recorrer(nodo.props.children, salida)
    }
    return salida
  }
  let arbol
  const pintar = () => {
    cursor = 0
    arbol = recorrer(ContactForm(props), [])
  }
  pintar()

  const buscar = (condicion) => arbol.find(condicion)
  return {
    fieldset: () => buscar((el) => el.type === 'fieldset'),
    form: () => buscar((el) => el.type === 'form'),
    boton: () => buscar((el) => el.type === 'button' && el.props.type === 'submit'),
    escribir(name, value) {
      buscar((el) => el.props.name === name && el.props.onChange).props.onChange({ target: { name, value } })
      pintar()
    },
    ejecutarEfectos() {
      efectos.splice(0).forEach((efecto) => efecto())
      pintar()
    },
    pintar,
  }
}

async function conDobles(cuerpo) {
  const peticiones = []
  const fetchPrevio = globalThis.fetch
  globalThis.fetch = async (...args) => (peticiones.push(args), { ok: true })
  globalThis.document = { getElementById: () => null }
  try {
    await cuerpo(peticiones)
  } finally {
    globalThis.fetch = fetchPrevio
    delete globalThis.document
  }
}

for (const { nombre, props, kind, about } of VARIANTES) {
  test(`montado en ${nombre}: se habilita y envía por la vía habitual`, async () => {
    await conDobles(async (peticiones) => {
      const formulario = await montar(props)
      assert.ok(formulario.fieldset(), 'los controles van dentro de un fieldset')
      assert.equal(formulario.fieldset().props.disabled, true)
      formulario.ejecutarEfectos()
      assert.equal(formulario.fieldset().props.disabled, false)
      assert.equal(formulario.boton().props.disabled, false)

      formulario.escribir('name', 'Persona Ficticia')
      formulario.escribir('email', 'ficticia@example.invalid')
      formulario.escribir('message', 'Mensaje de prueba')

      let evitado = 0
      const envio = formulario.form().props.onSubmit({ preventDefault: () => { evitado += 1 } })
      formulario.pintar()
      assert.equal(formulario.boton().props.disabled, true, 'mientras envía no se repite')
      await envio

      assert.equal(evitado, 1)
      assert.equal(peticiones.length, 1)
      const [destino, opciones] = peticiones[0]
      assert.equal(destino, '/api/contact')
      assert.equal(opciones.method, 'POST')
      assert.equal(opciones.headers['Content-Type'], 'application/json')
      assert.deepEqual(JSON.parse(opciones.body), {
        kind,
        about,
        name: 'Persona Ficticia',
        email: 'ficticia@example.invalid',
        message: 'Mensaje de prueba',
      })
    })
  })

  test(`montado en ${nombre}: con campos inválidos no envía nada`, async () => {
    await conDobles(async (peticiones) => {
      const formulario = await montar(props)
      formulario.ejecutarEfectos()
      formulario.escribir('email', 'no-es-un-correo')
      await formulario.form().props.onSubmit({ preventDefault() {} })
      assert.equal(peticiones.length, 0)
    })
  })
}
