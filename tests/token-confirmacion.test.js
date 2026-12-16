import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenVigente, VIDA_TOKEN_MS, filtroToken, hashToken } from '../lib/token-confirmacion.js';
import Modelo from './dobles/modelo.mjs';
import estado, { reiniciar } from './dobles/estado.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');
const DIAS = 24 * 60 * 60 * 1000;
const ahora = new Date('2026-11-30T12:00:00Z');
const haceDias = (dias) => new Date(ahora.getTime() - dias * DIAS);

test('el enlace de confirmación dura siete días', () => {
  assert.equal(VIDA_TOKEN_MS, 7 * DIAS);
});

test('un token de hace 6 días sigue valiendo', () => {
  assert.equal(tokenVigente(haceDias(6), ahora), true);
});

test('un token de hace 8 días ya no vale', () => {
  assert.equal(tokenVigente(haceDias(8), ahora), false);
});

test('justo al cumplir los 7 días el token caduca', () => {
  assert.equal(tokenVigente(haceDias(7), ahora), false);
  assert.equal(tokenVigente(new Date(haceDias(7).getTime() + 1000), ahora), true);
});

test('sin fecha de creación el token no vale', () => {
  assert.equal(tokenVigente(null, ahora), false);
  assert.equal(tokenVigente('no es una fecha', ahora), false);
});

test('la confirmación comprueba la antigüedad antes de confirmar', () => {
  const fuente = leer('app/api/contact/confirm/route.js');
  assert.match(fuente, /tokenVigente/);
  assert.match(fuente, /createdAt/);
});

// --- filtroToken: solo por hash (hallazgo 006) --------------------------------------

const TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('una fila heredada con el token en claro y sin tokenHash ya no se encuentra', async () => {
  reiniciar();
  estado.doc = { _id: 'viejo', token: TOKEN, confirmado: false, createdAt: new Date() };
  assert.equal(await Modelo.findOne(filtroToken(TOKEN)), null);
});

test('una fila con tokenHash se encuentra con el token en claro del enlace', async () => {
  reiniciar();
  estado.doc = { _id: 'nuevo', tokenHash: hashToken(TOKEN), token: null, confirmado: false };
  assert.equal((await Modelo.findOne(filtroToken(TOKEN)))?._id, 'nuevo');
});

test('un token distinto no encuentra la fila con tokenHash', async () => {
  reiniciar();
  estado.doc = { _id: 'nuevo', tokenHash: hashToken(TOKEN) };
  assert.equal(await Modelo.findOne(filtroToken('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')), null);
});
