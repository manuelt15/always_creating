import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { planRellenoVencimiento } from '../lib/conservacion-mensajes.js'

test('rellena solo los mensajes sin vencimiento y con fecha válida', () => {
  const yaTiene = new Date('2027-11-15T14:22:22.766Z');
  const plan = planRellenoVencimiento([
    { _id: 'antiguo', createdAt: new Date('2026-05-10T14:48:00.379Z') },
    { _id: 'con-fecha', createdAt: new Date('2026-11-15T14:22:22.766Z'), vencimiento: yaTiene },
    { _id: 'sin-fecha' },
    { _id: 'fecha-rota', createdAt: 'no es una fecha' },
  ]);
  assert.deepEqual(plan, [
    { id: 'antiguo', vencimiento: new Date('2027-05-10T14:48:00.379Z') },
  ]);
});

test('el plan es idempotente: lo ya rellenado no vuelve a entrar', () => {
  const plan = planRellenoVencimiento([
    { _id: 'uno', createdAt: new Date('2026-01-15T09:30:00Z') },
  ]);
  const segunda = planRellenoVencimiento([
    { _id: 'uno', createdAt: new Date('2026-01-15T09:30:00Z'), vencimiento: plan[0].vencimiento },
  ]);
  assert.deepEqual(segunda, []);
});

// --- Vencimiento según el estado y migración del token ------------------------------

const DIA_MS = 24 * 60 * 60 * 1000

test('un mensaje sin vencimiento y sin confirmar se rellena a 7 días; confirmado, a 12 meses', () => {
  const creado = new Date('2026-05-10T14:48:00.379Z')
  const plan = planRellenoVencimiento([
    { _id: 'sin', createdAt: creado, confirmado: false },
    { _id: 'con', createdAt: creado, confirmado: true },
  ])
  assert.equal(plan.find((c) => c.id === 'sin').vencimiento.getTime(), creado.getTime() + 7 * DIA_MS)
  assert.equal(plan.find((c) => c.id === 'con').vencimiento.toISOString(), '2027-05-10T14:48:00.379Z')
})

test('un mensaje sin confirmar que sigue a 12 meses se corrige a 7 días; uno confirmado no se toca', () => {
  const creado = new Date('2026-12-05T10:00:00Z')
  const largo = new Date('2027-12-05T10:00:00Z')
  const plan = planRellenoVencimiento([
    { _id: 'sin', createdAt: creado, confirmado: false, vencimiento: largo },
    { _id: 'con', createdAt: creado, confirmado: true, vencimiento: largo },
  ])
  assert.equal(plan.length, 1)
  assert.equal(plan[0].id, 'sin')
  assert.equal(plan[0].vencimiento.getTime(), creado.getTime() + 7 * DIA_MS)
  assert.deepEqual(plan[0].vencimientoAnterior, largo)
})

test('el plan corregido es idempotente para los sin confirmar', () => {
  const creado = new Date('2026-12-05T10:00:00Z')
  const plan = planRellenoVencimiento([
    { _id: 'sin', createdAt: creado, confirmado: false, vencimiento: new Date(creado.getTime() + 7 * DIA_MS) },
  ])
  assert.deepEqual(plan, [])
})

test('un mensaje con token en claro y sin tokenHash entra en el plan con el sha256', () => {
  const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const creado = new Date('2026-12-05T10:00:00Z')
  const plan = planRellenoVencimiento([
    { _id: 'viejo', createdAt: creado, confirmado: false, vencimiento: new Date(creado.getTime() + 7 * DIA_MS), token: TOKEN },
    { _id: 'ya', createdAt: creado, confirmado: false, vencimiento: new Date(creado.getTime() + 7 * DIA_MS), token: null, tokenHash: 'x' },
  ])
  assert.equal(plan.length, 1)
  assert.equal(plan[0].id, 'viejo')
  assert.equal(plan[0].tokenHash, createHash('sha256').update(TOKEN).digest('hex'))
})

// --- Filas con tokenHash y token a la vez (migración a medias) -----------------------

test('una fila con tokenHash y token en claro entra en el plan solo para vaciar el claro', () => {
  const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const HASH = createHash('sha256').update(TOKEN).digest('hex')
  const creado = new Date('2026-12-05T10:00:00Z')
  const plan = planRellenoVencimiento([
    {
      _id: 'a-medias',
      createdAt: creado,
      confirmado: false,
      vencimiento: new Date(creado.getTime() + 7 * DIA_MS),
      tokenHash: HASH,
      token: TOKEN,
    },
    // Ya limpia: ni claro ni nada que cambiar.
    { _id: 'limpia', createdAt: creado, confirmado: false, vencimiento: new Date(creado.getTime() + 7 * DIA_MS), tokenHash: HASH, token: null },
  ])
  assert.deepEqual(plan, [{ id: 'a-medias', limpiarToken: true }])
})

test('si el tokenHash guardado no corresponde al token en claro, el plan lo reescribe', () => {
  const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const HASH = createHash('sha256').update(TOKEN).digest('hex')
  const creado = new Date('2026-12-05T10:00:00Z')
  const [cambio] = planRellenoVencimiento([
    { _id: 'x', createdAt: creado, confirmado: true, vencimiento: new Date('2027-12-05T10:00:00Z'), tokenHash: 'otro', token: TOKEN },
  ])
  assert.equal(cambio.tokenHash, HASH)
  assert.equal(cambio.vencimiento, undefined, 'el vencimiento ya era correcto')
})
