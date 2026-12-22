import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as validacion from '../lib/validation.js'
import * as registro from '../lib/experiments.js'

// Sin DOM ni dependencias nuevas: el JSX se compila con el SWC que trae Next y se
// evalúa en memoria, cambiando solo los módulos que se le pasan en `dobles`.
const require = createRequire(import.meta.url)
const { loadBindings, transform } = require('next/dist/build/swc')
await loadBindings()

async function cargar(ruta, dobles = {}) {
  const fuente = readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8')
  const { code } = await transform(fuente, {
    jsc: {
      parser: { syntax: 'ecmascript', jsx: true },
      transform: { react: { runtime: 'automatic' } },
      target: 'es2022',
    },
    module: { type: 'commonjs' },
  })
  const modulo = { exports: {} }
  const pedir = (nombre) => dobles[nombre] ?? require(nombre)
  new Function('require', 'module', 'exports', code)(pedir, modulo, modulo.exports)
  return modulo.exports.default
}

const { createElement, Fragment } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const CAMPOS = ['name', 'email', 'message']

function elementos(nodo, salida = []) {
  if (Array.isArray(nodo)) nodo.forEach((hijo) => elementos(hijo, salida))
  else if (nodo?.props) {
    salida.push(nodo)
    elementos(nodo.props.children, salida)
  }
  return salida
}

test('dos formularios en la misma página no repiten ningún id', async () => {
  const ContactForm = await cargar('components/ContactForm.jsx', { '@/lib/validation': validacion })
  const html = renderToStaticMarkup(
    createElement(Fragment, null, createElement(ContactForm), createElement(ContactForm)),
  )
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  const repetidos = ids.filter((id, i) => ids.indexOf(id) !== i)
  assert.deepEqual(repetidos, [])
})

test('al enviar con errores, el foco va al id del campo de ese formulario', async () => {
  const completo = { kind: 'idea', about: 'general', name: 'Ana', email: 'ana@example.com', message: 'Hola' }

  for (const campo of CAMPOS) {
    // Hooks mínimos: el primer useState es el formulario, con un solo campo vacío.
    let estados = 0
    const react = {
      useState: (inicial) => [estados++ === 0 ? { ...completo, [campo]: '' } : inicial, () => {}],
      useRef: () => ({ current: null }),
      useEffect: () => {},
      useId: () => 'propio',
    }
    const ContactForm = await cargar('components/ContactForm.jsx', { react, '@/lib/validation': validacion })
    const arbol = elementos(ContactForm({}))
    const control = arbol.find((el) => el.props.name === campo && el.props.onChange)

    const buscados = []
    globalThis.document = { getElementById: (id) => (buscados.push(id), null) }
    try {
      await arbol.find((el) => el.type === 'form').props.onSubmit({ preventDefault() {} })
    } finally {
      delete globalThis.document
    }

    assert.equal(control.props.id, `propio-${campo}`, campo)
    assert.deepEqual(buscados, [control.props.id], campo)
  }
})

test('Comentar enfoca el mensaje de su propio diálogo, no el de la portada', async () => {
  const CommentDialog = await cargar('components/CommentDialog.jsx', {
    react: { useState: (inicial) => [inicial, () => {}] },
    '@/components/ContactForm': () => null,
  })
  const arbol = elementos(CommentDialog({ experiment: { slug: 'x', number: '001', title: 'X' }, experiments: [] }))
  // Una cadena en initialFocus la busca ui-sdk dentro del contenido del diálogo.
  const contenido = arbol.find((el) => el.props.initialFocus)
  assert.equal(contenido.props.initialFocus, '[name="message"]')
})

test('el número sobre el título sale en la página completa y no en el panel', async () => {
  const ExperimentDetail = await cargar('components/ExperimentDetail.jsx', {
    '@/components/CommentDialog': () => null,
    '@/lib/experiments': registro,
    '@/lib/experiment-components': { EXPERIMENT_COMPONENTS: {} },
  })
  const experiment = registro.EXPERIMENTS.find((e) => e.kind === 'idea')
  const pintar = (props) => renderToStaticMarkup(createElement(ExperimentDetail, { experiment, ...props }))
  const sobreElTitulo = (html) => html.slice(0, html.indexOf('<h1')).includes(`E/<!-- -->${experiment.number}`)

  const pagina = pintar({ volver: createElement('a', { href: '/' }, 'Volver') })
  assert.ok(pagina.includes('<p class="label mt-10 text-accent">E/'), 'página completa')
  assert.equal(sobreElTitulo(pintar({})), false, 'panel')
  assert.ok(!pintar({}).includes('text-accent">E/'), 'panel')
})
