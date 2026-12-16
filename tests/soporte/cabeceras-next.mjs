// Resuelve las cabeceras finales de una ruta con las MISMAS piezas que usa `next start`
// (server/lib/router-utils/filesystem.js, buildCustomRoute): getPathMatch con strict,
// el regexModifier de Next y `sensitive` según experimental.caseSensitiveRoutes del config.
// Todas las reglas de headers() que casan se aplican en orden y, con la misma clave,
// gana la última (resolve-routes.js, «handle headers»).
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { getPathMatch } = require('next/dist/shared/lib/router/utils/path-match')
const { modifyRouteRegex } = require('next/dist/lib/redirect-status')

export async function cargarConfig(sufijo, entorno = 'production') {
  process.env.NODE_ENV = entorno
  const config = (await import(`../../next.config.mjs?${sufijo}`)).default
  return { config, reglas: await config.headers() }
}

export function cabecerasFinales({ config, reglas }, ruta) {
  const sensible = !!config.experimental?.caseSensitiveRoutes
  const finales = {}
  for (const regla of reglas) {
    const casa = getPathMatch(regla.source, {
      strict: true,
      removeUnnamedParams: true,
      regexModifier: (regex) => modifyRouteRegex(regex, undefined),
      sensitive: sensible,
    })
    if (!casa(ruta)) continue
    for (const { key, value } of regla.headers) finales[key.toLowerCase()] = value
  }
  return finales
}

export const directiva = (csp, nombre) =>
  csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${nombre} `) || d === nombre)
