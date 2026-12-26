import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import vm from 'node:vm'

const carpeta = new URL('../public/prototipos/aqua/', import.meta.url)
const html = readFileSync(new URL('index.html', carpeta), 'utf8')

// La CSP de producción no admite vídeo en data: (media-src cae en default-src 'self') y en
// desarrollo no hay CSP: incrustado se vería en local y no en la web.
test('el vídeo de la terminal es un archivo del propio sitio, no va incrustado', () => {
  assert.doesNotMatch(html, /data:(video|audio|font)\//)
  const src = html.match(/<video\b[^>]*\ssrc="([^"]+)"/)?.[1]
  assert.equal(src, 'terminal.mp4')
  assert.ok(existsSync(new URL(src, carpeta)), src)
})

test('Aqua no pide nada a otros sitios', () => {
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//)
  assert.doesNotMatch(html, /url\(\s*["']?(?:https?:)?\/\//)
})

// El script de Aqua se ejecuta entero en una VM con un DOM mínimo: así se ve qué hace al
// arrancar con la nota y con el almacenamiento, sin navegador.
const guion = html.match(/<script>([\s\S]*?)<\/script>/)[1]
const [, atributosNota, textoInicial] = html.match(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/)

function elemento() {
  const nodo = {
    children: [], style: {}, dataset: {}, atributos: {}, innerHTML: '', textContent: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    append(hijo) { nodo.children.push(hijo) },
    setAttribute(clave, valor) { nodo.atributos[clave] = valor },
    querySelector: () => elemento(),
    querySelectorAll: () => [elemento(), elemento(), elemento()],
    insertAdjacentHTML() {}, focus() {}, pause() {}, play: () => Promise.resolve(),
  }
  return nodo
}

// Apunta cada acceso: por método o como propiedad (localStorage.aquaNote).
function almacenEspia(inicial = {}) {
  const datos = { ...inicial }
  const accesos = []
  const metodos = {
    getItem: (k) => (accesos.push(['getItem', k]), datos[k] ?? null),
    setItem: (k, v) => { accesos.push(['setItem', k]); datos[k] = String(v) },
    removeItem: (k) => { accesos.push(['removeItem', k]); delete datos[k] },
    clear: () => { accesos.push(['clear']); for (const k of Object.keys(datos)) delete datos[k] },
  }
  const proxy = new Proxy(metodos, {
    get: (m, k) => m[k] ?? (accesos.push(['leer', k]), datos[k]),
    set: (_, k, v) => { accesos.push(['escribir', k]); datos[k] = String(v); return true },
  })
  return { proxy, accesos, datos }
}

function abrirAqua(almacen) {
  const nodos = new Map()
  const nodo = (selector) => {
    if (!nodos.has(selector)) nodos.set(selector, elemento())
    return nodos.get(selector)
  }
  const nota = Object.assign(nodo('textarea'), { defaultValue: textoInicial, value: textoInicial, select() {} })
  const oyentes = {}
  const contexto = {
    document: { querySelector: nodo, createElement: elemento },
    addEventListener: (tipo, fn) => (oyentes[tipo] ??= []).push(fn),
    innerWidth: 1200, innerHeight: 800,
    setInterval: () => 0, cancelAnimationFrame() {}, requestAnimationFrame: () => 0,
  }
  Object.defineProperty(contexto, 'localStorage', { get: almacen })
  vm.runInNewContext(guion, contexto)
  const emitir = (tipo, evento) => (oyentes[tipo] ?? []).forEach((fn) => fn(evento))
  const escribir = (texto) => {
    nota.value = texto
    nota.oninput?.({ target: nota })
    emitir('input', { target: nota })
  }
  // reset() termina abriendo la primera carta: si se ve, el arranque llegó hasta el final.
  const arrancado = () => nodo('article').innerHTML.includes('es una tontería')
  return { nodo, nota, emitir, escribir, arrancado }
}

test('Aqua no lee ni vuelve a crear la nota guardada: solo borra la copia antigua', () => {
  for (const sembrado of [{ aquaNote: 'nota de otra persona', theme: 'lima' }, { theme: 'lima' }]) {
    const almacen = almacenEspia(sembrado)
    const aqua = abrirAqua(() => almacen.proxy)
    assert.equal(aqua.nota.value, textoInicial)
    aqua.escribir('mi nota')
    assert.equal(aqua.nota.value, 'mi nota')
    assert.deepEqual(almacen.accesos, [['removeItem', 'aquaNote']])
    assert.deepEqual(almacen.datos, { theme: 'lima' })
    assert.ok(aqua.arrancado())
    assert.equal(abrirAqua(() => almacen.proxy).nota.value, textoInicial)
  }
})

test('cerrar y abrir la nota dentro de Aqua conserva lo escrito', () => {
  const almacen = almacenEspia()
  const aqua = abrirAqua(() => almacen.proxy)
  aqua.escribir('mi nota')
  aqua.nodo('#note button').onclick()
  aqua.nodo('#dock').children.find((b) => b.atributos['aria-label'] === 'Notas Adhesivas').onclick()
  assert.equal(aqua.nota.value, 'mi nota')
})

test('sin almacenamiento, Aqua arranca y la nota se puede editar', () => {
  const roto = () => { throw new Error('SecurityError') }
  for (const almacen of [roto, () => ({ removeItem: roto })]) {
    const aqua = abrirAqua(almacen)
    assert.ok(aqua.arrancado())
    aqua.escribir('mi nota')
    assert.equal(aqua.nota.value, 'mi nota')
  }
})

test('al volver desde la caché de navegación, la nota recupera el texto inicial', () => {
  const almacen = almacenEspia()
  const aqua = abrirAqua(() => almacen.proxy)
  aqua.escribir('mi nota')
  aqua.emitir('pageshow', { persisted: false })
  assert.equal(aqua.nota.value, 'mi nota')
  aqua.emitir('pageshow', { persisted: true })
  assert.equal(aqua.nota.value, textoInicial)
})

test('el navegador no autocompleta la nota', () => {
  assert.match(atributosNota, /\sautocomplete="off"/)
})
