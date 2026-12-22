import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Sin DOM ni dependencias nuevas: el JSX se compila con el SWC que trae Next y se
// evalúa en memoria, cambiando solo los módulos que se le pasan en `dobles`.
export const require = createRequire(import.meta.url)
const { loadBindings, transform } = require('next/dist/build/swc')
await loadBindings()

export async function cargar(ruta, dobles = {}) {
  const fuente = readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8')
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
