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

// Ronda 2: el tope por IP va anclado a la ventana del cubo global, no a una ventana propia.
const MIN = 60 * 1000

test('una IP que espera a que se renueve su propia ventana no pasa de 5 dentro de la misma ventana global', async () => {
  // t=0: otra IP abre la ventana global G0 (dura hasta t=60).
  await envio('10.7.0.1')
  // t=30: la IP B abre su contador propio (una petición).
  reloj += 30 * MIN
  assert.equal((await envio('10.7.0.2')).status, 201)
  // t=61: G0 caducó; la primera petición de B abre G1 (t=61 a t=121). Gasta cuatro.
  reloj += 31 * MIN
  let enG1 = 0
  for (let i = 0; i < 4; i += 1) if ((await envio('10.7.0.2')).status === 201) enG1 += 1
  // t=91: con ventana propia, el contador de B (abierto en t=30) se renueva dentro de G1.
  reloj += 30 * MIN
  for (let i = 0; i < 5; i += 1) if ((await envio('10.7.0.2')).status === 201) enG1 += 1
  assert.equal(enG1, 5, 'B no puede gastar más de 5 en una misma ventana global')
})

test('sin IP fiable (sin cabeceras) el tope por IP no se comparte: seis peticiones pasan con cupo libre', async () => {
  for (let i = 0; i < 6; i += 1) {
    // Se separan más de 10 min para no chocar con el límite general de 5 por 10 min,
    // que es anterior a la ronda 1 y no es el que se prueba aquí.
    const r = await POST(new Request('https://always.test/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', email: `anonimo${i}@example.com`, message: 'Hola' }),
    }))
    assert.equal(r.status, 201, `la petición ${i + 1} sin cabeceras no debe cortarse`)
    reloj += DIEZ_MIN_Y_UN_SEG
  }
})

// Ronda 3: la ventana global puede renovarse ENTRE la mirada y el cargo de una misma petición.
test('si la ventana global se renueva entre la mirada y el cargo, el cargo cuenta también en el tope de la ventana nueva', async () => {
  await envio('10.6.0.1') // t=0 abre G0 (hasta t=60)
  reloj += 59 * MIN
  // La petición de B mira G0, pero antes de cargar el global el reloj pasa a t=61 (G1 nace).
  let cargos = 0
  estado.antesDeContar = (_filtro, cambio) => {
    if (cambio.$inc?.cuenta === 1 && (cargos += 1) === 3) {
      // Cargos con 1: IP 10 min, destinatario y tope por IP. El reloj salta al empezar este
      // tercero (su `ahora` ya se leyó), así que el cargo global que viene lo ve ya en t=61.
      reloj = 1_800_000_000_000 + 61 * MIN
      estado.antesDeContar = null
    }
  }
  let enG1 = 0
  if ((await envio('10.6.0.2')).status === 201) enG1 += 1
  assert.equal(enG1, 1, 'la petición que cruza la renovación pasa')
  // Ya en G1 (t=72 y t=83), B insiste: en total no puede gastar más de 5 en G1.
  reloj += 11 * MIN
  for (let i = 0; i < 4; i += 1) if ((await envio('10.6.0.2')).status === 201) enG1 += 1
  reloj += 11 * MIN
  if ((await envio('10.6.0.2')).status === 201) enG1 += 1
  assert.equal(enG1, 5, 'B no puede gastar más de 5 en G1, contando la petición que cruzó')
})

// Ronda 3 (calidad): el suelo de 1 segundo. La ventana global puede vencer mientras se resuelve
// el corte; sin el suelo la cabecera saldría «0» o negativa, y un cliente que lee 0 reintenta al
// instante contra un contador que sigue lleno.
test('el Retry-After del 429 por IP nunca baja de 1 segundo aunque la ventana global venza al responder', async () => {
  await envio('10.4.0.1') // t=0 abre G0 (hasta t=60)
  reloj += 2800 * 1000 // t=46m40s: el contador de la IP de B nace aquí, dentro de G0
  for (let i = 0; i < 5; i += 1) assert.equal((await envio('10.4.0.2')).status, 201)
  reloj += 799 * 1000 // t=59m59s: la mirada ve G0 viva y el cupo de B agotado
  let llamadas = 0
  estado.antesDeContar = (_filtro, cambio) => {
    // La 3.ª es la mirada del global (incremento 0): al empezar, su `ahora` (t=59m59s) ya se
    // leyó, así que el reloj puede saltar a t=66m40s sin que la mirada vea la ventana nueva.
    // El tope por IP de después cuenta ya con el reloj vencido, y el corte se resuelve a esa hora.
    if (cambio.$inc && (llamadas += 1) === 3) {
      reloj = 1_800_000_000_000 + 4000 * 1000
      estado.antesDeContar = null
    }
  }
  const r = await envio('10.4.0.2')
  assert.equal(r.status, 429, 'el cupo de la IP sigue lleno y se corta')
  const espera = Number(r.headers.get('retry-after'))
  assert.ok(espera >= 1, `Retry-After ${espera}s: la ventana vencida no puede dejar 0 ni un valor negativo`)
})

// Ronda 3 (calidad): el 429 que sale de la recuenta en la ventana nueva. Si al recuenta no le
// queda cupo o falla la base, el Retry-After se acota al fin de la ventana NUEVA (la que manda),
// no al de la vieja (ya cerrada), que lo dejaría en el suelo de 1 s.
test('el 429 de la recuenta acota su Retry-After a la ventana nueva, no a la vieja ya cerrada', async () => {
  await envio('10.3.0.1') // t=0 abre G0 (hasta t=60)
  reloj += 59 * MIN
  let cargos = 0
  estado.antesDeContar = (_filtro, cambio) => {
    // El tope por IP (3.er cargo) se cuenta aún en G0; el cargo global de después ve la ventana
    // ya vencida y la reinicia: ahí nace G1.
    if (cambio.$inc?.cuenta === 1 && (cargos += 1) === 3) reloj = 1_800_000_000_000 + 61 * MIN
    // La base se cae justo al renovar la ventana, así que la recuenta en G1 no puede contar y
    // comprobarLimite responde fallo cerrado (30 s). Es el único estado en que la recuenta corta.
    if (cambio.$set) {
      estado.falloMongo = new Error('la base se cae al renovar la ventana global')
      estado.antesDeContar = null
    }
  }
  const r = await envio('10.3.0.2')
  assert.equal(r.status, 429, 'sin poder contar en la ventana nueva, se corta (fallar cerrado)')
  const espera = Number(r.headers.get('retry-after'))
  assert.ok(espera >= 30, `Retry-After ${espera}s: acotado a la ventana vieja ya cerrada daría 1 s en vez del respaldo de fallo`)
})

test('el Retry-After del 429 por IP no pasa del fin de la ventana global', async () => {
  await envio('10.5.0.1') // t=0 abre G0 (hasta t=60)
  reloj += 30 * MIN
  for (let i = 0; i < 3; i += 1) await envio('10.5.0.2')
  reloj += 11 * MIN
  for (let i = 0; i < 2; i += 1) await envio('10.5.0.2')
  reloj += 11 * MIN // t=52: quedan 8 min de G0
  const r = await envio('10.5.0.2')
  assert.equal(r.status, 429)
  const espera = Number(r.headers.get('retry-after'))
  assert.ok(espera > 0 && espera <= 8 * 60, `Retry-After ${espera}s sobrepasa el fin de la ventana global (480s)`)
})
