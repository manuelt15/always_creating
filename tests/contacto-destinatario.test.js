import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claveDestino,
  comprobarLimite,
  reiniciarLimites,
  LIMITE_POR_DESTINO,
  LIMITE_GLOBAL,
} from '../lib/rate-limit.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');
const UNA_HORA = 60 * 60 * 1000;

test('la clave de destinatario normaliza espacios y mayúsculas', () => {
  assert.equal(claveDestino('  Ana@Example.COM '), 'destino:ana@example.com');
});

test('el límite por destinatario corta el tercer correo a la misma dirección', () => {
  reiniciarLimites();
  const clave = claveDestino('ana@example.com');
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA };
  assert.equal(comprobarLimite(clave, opciones).ok, true);
  assert.equal(comprobarLimite(clave, opciones).ok, true);
  const cortado = comprobarLimite(clave, opciones);
  assert.equal(cortado.ok, false);
  assert.ok(cortado.reintentarEn > 0);
});

test('mayúsculas y espacios caen en el mismo cubo de destinatario', () => {
  reiniciarLimites();
  const opciones = { limite: LIMITE_POR_DESTINO, ventanaMs: UNA_HORA };
  comprobarLimite(claveDestino('Ana@Example.com'), opciones);
  comprobarLimite(claveDestino('ana@example.com '), opciones);
  assert.equal(comprobarLimite(claveDestino('ANA@EXAMPLE.COM'), opciones).ok, false);
});

test('hay un tope global además del de IP y del de destinatario', () => {
  assert.ok(Number.isInteger(LIMITE_GLOBAL) && LIMITE_GLOBAL > 0);
  reiniciarLimites();
  const opciones = { limite: LIMITE_GLOBAL, ventanaMs: UNA_HORA };
  for (let i = 0; i < LIMITE_GLOBAL; i += 1) {
    assert.equal(comprobarLimite('contacto:global', opciones).ok, true);
  }
  assert.equal(comprobarLimite('contacto:global', opciones).ok, false);
});

test('la ruta limita por destinatario y globalmente antes de guardar', () => {
  const fuente = leer('app/api/contact/route.js');
  assert.match(fuente, /claveDestino\(email\)/);
  assert.match(fuente, /LIMITE_POR_DESTINO/);
  assert.match(fuente, /LIMITE_GLOBAL/);
  const alta = fuente.indexOf('ContactMessage.create');
  assert.ok(alta > -1, 'la ruta tiene que crear el mensaje');
  assert.ok(fuente.indexOf('claveDestino(email)') < alta, 'el límite por destinatario va antes del alta');
  assert.ok(fuente.indexOf('LIMITE_GLOBAL') < alta, 'el límite global va antes del alta');
});
