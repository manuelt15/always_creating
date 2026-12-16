// Hallazgo 007: unas pocas IPs no pueden agotar el cupo global y cerrar el formulario a todos,
// pero el techo global de correos de verificación por hora tiene que seguir existiendo.
import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { POST } from '../app/api/contact/route.js'
import { reiniciarLimites, LIMITE_GLOBAL } from '../lib/rate-limit.js'
import { reiniciar, estado } from './dobles/estado.mjs'

const DIEZ_MIN_Y_UN_SEG = 10 * 60 * 1000 + 1000

let reloj
beforeEach(async () => {
  reloj = 1_800_000_000_000
  mock.method(Date, 'now', () => reloj)
  reiniciar()
  await reiniciarLimites()
})
afterEach(() => mock.restoreAll())

const peticion = (ip, email) =>
  new Request('https://always.test/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ name: 'Ana', email, message: 'Hola' }),
  })

let contador = 0
const envio = (ip) => POST(peticion(ip, `persona${contador++}@example.com`))

test('tres IPs que cambian de destinatario no pueden cerrar el formulario a un cuarto visitante', async () => {
  const atacantes = ['10.9.0.1', '10.9.0.2', '10.9.0.3']
  // Cinco por IP y ventana de 10 min (el tope por IP), cinco ventanas dentro de la misma hora.
  for (let ronda = 0; ronda < 5; ronda += 1) {
    for (const ip of atacantes) {
      for (let i = 0; i < 5; i += 1) await envio(ip)
    }
    reloj += DIEZ_MIN_Y_UN_SEG
  }
  const legitimo = await envio('192.168.5.5')
  assert.equal(legitimo.status, 201, 'un visitante ajeno al ataque debe poder escribir')
})

test('el techo global sigue: con muchas IPs distintas se alcanza y se corta', async () => {
  const ips = Math.ceil(LIMITE_GLOBAL / 5)
  let aceptados = 0
  for (let n = 0; n < ips; n += 1) {
    for (let i = 0; i < 5; i += 1) {
      if ((await envio(`10.8.0.${n}`)).status === 201) aceptados += 1
    }
  }
  assert.equal(aceptados, LIMITE_GLOBAL, 'las IPs distintas llenan el cupo global')
  assert.equal((await envio('10.8.1.1')).status, 429, 'pasado el techo, se corta a todos')
  assert.equal(estado.envios.length, LIMITE_GLOBAL)
})
