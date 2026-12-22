import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { cargar } from './soporte/jsx.mjs'
import * as panel from '../lib/panel-experimento.js'
import { crearCierre, panelVisible, vigilarLado } from '../lib/panel-experimento.js'

const leer = (relativa) => readFileSync(new URL(`../${relativa}`, import.meta.url), 'utf8')

// Ventana mínima: matchMedia evalúa el min-width de la consulta y avisa al cambiar el ancho.
function ventanaDe(ancho) {
  const consultas = []
  return {
    matchMedia(consulta) {
      const minimo = Number(consulta.match(/min-width:\s*(\d+)px/)[1])
      const oyentes = new Set()
      const mq = {
        minimo,
        oyentes,
        matches: ancho >= minimo,
        addEventListener: (_, fn) => oyentes.add(fn),
        removeEventListener: (_, fn) => oyentes.delete(fn),
      }
      consultas.push(mq)
      return mq
    },
    cambiar(nuevo) {
      for (const mq of consultas) {
        mq.matches = nuevo >= mq.minimo
        mq.oyentes.forEach((fn) => fn())
      }
    },
  }
}

test('el lado sigue al ancho: 767 sale de abajo, 768 de la derecha, y reacciona al cambio', () => {
  const lados = []
  vigilarLado(ventanaDe(767), (lado) => lados.push(lado))
  vigilarLado(ventanaDe(768), (lado) => lados.push(lado))
  assert.deepEqual(lados, ['bottom', 'right'])

  const ventana = ventanaDe(1440)
  const vistos = []
  const dejarDeVigilar = vigilarLado(ventana, (lado) => vistos.push(lado))
  ventana.cambiar(390)
  dejarDeVigilar()
  ventana.cambiar(1440)
  assert.deepEqual(vistos, ['right', 'bottom'])
})

test('el panel solo se ve en /lab/<slug>', () => {
  assert.equal(panelVisible('/lab/x'), true)
  for (const ruta of ['/', '/privacidad', '/lab', '/laboratorio/x']) {
    assert.equal(panelVisible(ruta), false, ruta)
  }
})

test('cerrar dos veces solo vuelve atrás una vez', () => {
  let veces = 0
  const cerrar = crearCierre(
    () => veces++,
    () => '/lab/x',
  )
  cerrar()
  cerrar()
  assert.equal(veces, 1)
})

test('si la ruta ya no es la del panel (atrás del navegador), cerrar no vuelve otra vez', () => {
  let veces = 0
  crearCierre(
    () => veces++,
    () => '/',
  )()
  assert.equal(veces, 0)
})

test('la página completa y la interceptada pintan ExperimentDetail, y @panel tiene default nulo', async () => {
  for (const ruta of ['app/lab/[slug]/page.js', 'app/@panel/(.)lab/[slug]/page.js']) {
    assert.ok(existsSync(new URL(`../${ruta}`, import.meta.url)), ruta)
    const fuente = leer(ruta)
    assert.match(fuente, /from '@\/components\/ExperimentDetail'/, ruta)
    assert.match(fuente, /<ExperimentDetail\b/, ruta)
  }
  assert.ok(existsSync(new URL('../app/@panel/default.js', import.meta.url)), 'default.js')
  const porDefecto = await import('../app/@panel/default.js')
  assert.equal(porDefecto.default(), null)
})

test('abrir el panel desde una card no mueve el scroll de la portada', () => {
  assert.match(leer('components/ExperimentCard.jsx'), /scroll=\{false\}/)
})

test('el Drawer se monta cerrado y se abre después: si nace abierto, no anima la entrada', async () => {
  // Hooks mínimos: los efectos corren tras pintar y se repinta mientras cambie el estado.
  const estados = []
  const previas = []
  let i, pendientes, cambio
  const react = {
    useState: (inicial) => {
      const n = i++
      if (!(n in estados)) estados[n] = typeof inicial === 'function' ? inicial() : inicial
      return [estados[n], (v) => { if (estados[n] !== v) { estados[n] = v; cambio = true } }]
    },
    useEffect: (efecto, deps) => {
      const n = i++
      if (!previas[n] || deps.some((d, k) => d !== previas[n][k])) pendientes.push(efecto)
      previas[n] = deps
    },
  }
  const { Drawer } = await import('@ui-sdk/react/drawer')
  const ExperimentPanel = await cargar('components/ExperimentPanel.jsx', {
    react,
    'next/navigation': { useRouter: () => ({ back() {} }), usePathname: () => '/lab/x' },
    'lucide-react': { X: () => null },
    '@ui-sdk/react/drawer': { Drawer, DrawerBackdrop: 'div', DrawerClose: 'button', DrawerContent: 'div' },
    '@/lib/panel-experimento': panel,
  })

  const abiertos = []
  globalThis.window = ventanaDe(1440)
  try {
    do {
      i = 0
      pendientes = []
      cambio = false
      const arbol = ExperimentPanel({ slug: 'x', number: '001', children: null })
      if (arbol) abiertos.push(arbol.props.open)
      pendientes.forEach((efecto) => efecto())
    } while (cambio)
  } finally {
    delete globalThis.window
  }
  assert.deepEqual(abiertos, [false, true])
})
