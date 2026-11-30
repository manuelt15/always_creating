import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  vencimientoMensaje,
  mensajeVencido,
  MESES_CONSERVACION,
} from '../lib/conservacion-mensajes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');
const ahora = new Date('2026-11-30T12:00:00Z');

const mesesAtras = (meses) => {
  const fecha = new Date(ahora);
  fecha.setUTCMonth(fecha.getUTCMonth() - meses);
  return fecha;
};

test('los mensajes se conservan doce meses', () => {
  assert.equal(MESES_CONSERVACION, 12);
});

test('el vencimiento son doce meses después de la recepción', () => {
  assert.equal(
    vencimientoMensaje(new Date('2026-01-15T09:30:00Z')).toISOString(),
    '2027-01-15T09:30:00.000Z',
  );
});

test('un mensaje de hace 11 meses no está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(11), ahora), false);
});

test('un mensaje de hace 13 meses está vencido', () => {
  assert.equal(mensajeVencido(mesesAtras(13), ahora), true);
});

test('sin fecha de creación no hay vencimiento', () => {
  assert.equal(vencimientoMensaje(null), null);
  assert.equal(mensajeVencido(null, ahora), false);
});

test('el modelo declara el vencimiento y su índice TTL', () => {
  const modelo = leer('lib/models/ContactMessage.js');
  assert.match(modelo, /vencimiento:\s*\{\s*type:\s*Date/);
  assert.match(modelo, /index\(\{\s*vencimiento:\s*1\s*\},\s*\{\s*expireAfterSeconds:\s*0\s*\}\)/);
});

test('el alta del mensaje guarda su vencimiento', () => {
  const fuente = leer('app/api/contact/route.js');
  assert.match(fuente, /vencimientoMensaje/);
  assert.match(fuente, /vencimiento/);
});
