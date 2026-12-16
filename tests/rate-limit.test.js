import { test, mock, beforeEach } from 'node:test'
import { reiniciar, estado } from './dobles/estado.mjs'
import assert from 'node:assert/strict'
import {
  claveCliente,
  claveDestino,
  comprobarLimite,
  reiniciarLimites,
  LIMITE_GLOBAL,
  VENTANA_GLOBAL_MS,
  LIMITE_POR_DESTINO,
  VENTANA_DESTINO_MS,
} from '../lib/rate-limit.js'

beforeEach(async () => {
  reiniciar()
  await reiniciarLimites()
})

test('la primera peticion pasa y la sexta se corta', async () => {
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await comprobarLimite('prueba')).ok, true)
  }
  const bloqueada = await comprobarLimite('prueba')
  assert.equal(bloqueada.ok, false)
  assert.ok(bloqueada.reintentarEn > 0)
})

test('el limite es por clave, no global', async () => {
  for (let i = 0; i < 5; i += 1) await comprobarLimite('a')
  assert.equal((await comprobarLimite('a')).ok, false)
  assert.equal((await comprobarLimite('b')).ok, true)
})

test('el tope global es de 40 por hora: el 41 se corta', async () => {
  const opciones = { limite: LIMITE_GLOBAL, ventanaMs: VENTANA_GLOBAL_MS }
  for (let i = 0; i < 40; i += 1) {
    assert.equal((await comprobarLimite('contacto:global', opciones)).ok, true, `petición ${i + 1}`)
  }
  assert.equal((await comprobarLimite('contacto:global', opciones)).ok, false)
})

test('la ventana del destinatario es de una hora, no de diez minutos', async () => {
  mock.timers.enable({ apis: ['Date'] })
  try {
    const clave = claveDestino('ana@example.com')
    const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: VENTANA_DESTINO_MS }
    assert.equal((await comprobarLimite(clave, opciones)).ok, true)
    assert.equal((await comprobarLimite(clave, opciones)).ok, true)
    assert.equal((await comprobarLimite(clave, opciones)).ok, false)
    mock.timers.tick(11 * 60 * 1000)
    assert.equal(
      (await comprobarLimite(clave, opciones)).ok,
      false,
      'a los 11 minutos sigue dentro de la hora y no se reinicia',
    )
  } finally {
    mock.timers.reset()
  }
})

test('mirar una ventana sin gastar (incremento 0) tampoco gasta al abrir la siguiente', async () => {
  mock.timers.enable({ apis: ['Date'] })
  try {
    // El tope por IP se ancla a la ventana del cubo global mirándolo con incremento 0. Si abrir
    // una ventana nueva costara una unidad, el cupo global real sería una menos por ventana y
    // el formulario se cerraría antes de lo que dice LIMITE_GLOBAL.
    const opciones = { limite: 1, ventanaMs: VENTANA_GLOBAL_MS, incremento: 0 }
    assert.equal((await comprobarLimite('contacto:global', opciones)).ok, true)
    mock.timers.tick(VENTANA_GLOBAL_MS + 1)
    const siguiente = await comprobarLimite('contacto:global', opciones)
    assert.equal(siguiente.ok, true, 'la ventana nueva se abre sin gastar cupo')
    assert.equal(siguiente.restantes, 1)
  } finally {
    mock.timers.reset()
  }
})

test('la ventana se reinicia al expirar', async () => {
  // Con ventana de 1 ms y un setTimeout real, un retraso de la máquina entre la primera y la
  // segunda llamada reiniciaba la ventana y el segundo intento pasaba. El reloj se simula:
  // solo avanza cuando se pide, así la carga de la máquina no cambia el resultado.
  mock.timers.enable({ apis: ['Date'] })
  try {
    const opciones = { limite: 1, ventanaMs: 60_000 }
    assert.equal((await comprobarLimite('ventana', opciones)).ok, true)
    assert.equal(
      (await comprobarLimite('ventana', opciones)).ok,
      false,
      'dentro de la ventana el segundo intento se corta',
    )
    mock.timers.tick(60_001)
    assert.equal(
      (await comprobarLimite('ventana', opciones)).ok,
      true,
      'al expirar la ventana el siguiente intento pasa',
    )
  } finally {
    mock.timers.reset()
  }
})

test('la clave sale del último salto de x-forwarded-for, no del que escribe el cliente', () => {
  const request = { headers: new Headers({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }) }
  assert.equal(claveCliente(request, 'contacto'), 'contacto:10.0.0.1')
})

test('si el proxy fija x-real-ip, esa manda', () => {
  const request = {
    headers: new Headers({ 'x-real-ip': '10.0.0.1', 'x-forwarded-for': '9.9.9.9' }),
  }
  assert.equal(claveCliente(request, 'contacto'), 'contacto:10.0.0.1')
})

test('sin cabecera de IP la clave no revienta', () => {
  const request = { headers: new Headers() }
  assert.equal(claveCliente(request, 'contacto'), 'contacto:desconocida')
})
