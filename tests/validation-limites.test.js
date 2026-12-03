import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateContact,
  validateEmail,
  MAX_NAME,
  MAX_EMAIL,
  MAX_MESSAGE,
} from '../lib/validation.js'

const base = { name: 'Ana', email: 'ana@example.com', message: 'Hola' }

test('los topes del servidor coinciden con el formulario', () => {
  assert.equal(MAX_NAME, 100)
  assert.equal(MAX_EMAIL, 254)
  assert.equal(MAX_MESSAGE, 2000)
})

test('el nombre tiene tope de 100 caracteres', () => {
  assert.equal(validateContact({ ...base, name: 'a'.repeat(MAX_NAME) }).ok, true)
  const largo = validateContact({ ...base, name: 'a'.repeat(MAX_NAME + 1) })
  assert.equal(largo.ok, false)
  assert.equal(largo.error, 'Name too long')
})

test('el tope del nombre cuenta los espacios de los extremos', () => {
  const conEspacio = validateContact({ ...base, name: 'a'.repeat(MAX_NAME) + ' ' })
  assert.equal(conEspacio.ok, false)
  assert.equal(conEspacio.error, 'Name too long')
})

test('el correo tiene tope de 254 caracteres', () => {
  const dominio = '@example.com'
  const justo = 'a'.repeat(MAX_EMAIL - dominio.length) + dominio
  assert.equal(justo.length, MAX_EMAIL)
  assert.equal(validateEmail(justo).ok, true)
  const largo = 'a'.repeat(MAX_EMAIL - dominio.length + 1) + dominio
  assert.equal(validateEmail(largo).ok, false)
  assert.equal(validateContact({ ...base, email: largo }).ok, false)
})

test('el tope del correo no cuenta los espacios de los extremos', () => {
  const dominio = '@example.com'
  const justo = 'a'.repeat(MAX_EMAIL - dominio.length) + dominio
  assert.equal(validateEmail(`  ${justo}  `).ok, true)
})

test('el mensaje tiene tope de 2.000 caracteres', () => {
  assert.equal(validateContact({ ...base, message: 'a'.repeat(MAX_MESSAGE) }).ok, true)
  const largo = validateContact({ ...base, message: 'a'.repeat(MAX_MESSAGE + 1) })
  assert.equal(largo.ok, false)
  assert.equal(largo.error, 'Message too long')
})

test('el tope del mensaje cuenta los espacios de los extremos', () => {
  const conEspacio = validateContact({ ...base, message: 'a'.repeat(MAX_MESSAGE) + ' ' })
  assert.equal(conEspacio.ok, false)
  assert.equal(conEspacio.error, 'Message too long')
})
