import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planRellenoVencimiento } from '../lib/conservacion-mensajes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');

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

test('el script de conservación rellena y crea el índice TTL', () => {
  const script = leer('scripts/conservacion-mensajes.mjs');
  assert.match(script, /planRellenoVencimiento/);
  assert.match(script, /createIndexes/);
  assert.match(script, /--aplicar/);
  assert.match(script, /vencimiento: null/);
  assert.match(script, /update: \{ \$set: \{ vencimiento \} \}/);
});
