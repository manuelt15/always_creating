// Cargador de pruebas: resuelve los alias `@/` que usa Next y sustituye por dobles
// los módulos que hablan con el exterior (Mongo, el modelo y Resend). Se registra con
// `node --import ./tests/soporte/alias.mjs`, así los tests ejecutan las rutas de verdad.
import { registerHooks } from 'node:module'
import { hooks } from './cargador.mjs'

registerHooks(hooks)
