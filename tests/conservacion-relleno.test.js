import { test } from 'node:test'
import assert from 'node:assert/strict'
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
