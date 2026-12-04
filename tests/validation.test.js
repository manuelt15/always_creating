import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateContact, validateEmail } from '../lib/validation.js';

test('email válido pasa', () => {
  assert.deepEqual(validateEmail('persona@example.com'), { ok: true, error: null });
});

test('email inválido no pasa', () => {
  assert.equal(validateEmail('no-es-email').ok, false);
  assert.equal(validateEmail('sin@punto').ok, false);
  assert.equal(validateEmail('').ok, false);
});

test('contacto válido pasa', () => {
  assert.deepEqual(
    validateContact({ name: 'Ana', email: 'ana@example.com', message: 'Hola' }),
    { ok: true, error: null },
  );
});

test('mensaje vacío no pasa', () => {
  const result = validateContact({ name: 'Ana', email: 'ana@example.com', message: '   ' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Message is required');
});

test('nombre vacío no pasa', () => {
  const result = validateContact({ name: '', email: 'ana@example.com', message: 'Hola' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Name is required');
});

test('un nombre de solo invisibles no pasa', () => {
  const result = validateContact({
    name: '\u200B\u200C\u200D\u2060',
    email: 'ana@example.com',
    message: 'Hola',
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Name is required');
});

test('un mensaje de solo invisibles no pasa', () => {
  const result = validateContact({
    name: 'Ana',
    email: 'ana@example.com',
    message: '\u200B\u2060\uFEFF',
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Message is required');
});

test('los invisibles interiores se quitan antes de medir', () => {
  assert.equal(
    validateContact({ name: 'A\u200Bna', email: 'an\u200Ba@example.com', message: 'Ho\u200Bla' }).ok,
    true,
  );
});

test('tipo desconocido no pasa', () => {
  const result = validateContact({ name: 'Ana', email: 'ana@example.com', message: 'Hola', kind: 'spam' });
  assert.equal(result.ok, false);
});

test('comentario sobre un experimento que existe pasa', () => {
  const body = { name: 'Ana', email: 'ana@example.com', message: 'Hola', kind: 'comment', about: 'campo-dither' };
  assert.equal(validateContact(body, ['campo-dither']).ok, true);
});

test('comentario sobre un experimento que no existe no pasa', () => {
  const body = { name: 'Ana', email: 'ana@example.com', message: 'Hola', kind: 'comment', about: 'inventado' };
  assert.equal(validateContact(body, ['campo-dither']).ok, false);
});
