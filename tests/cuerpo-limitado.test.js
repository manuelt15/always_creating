import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerCuerpoLimitado, CuerpoDemasiadoGrande } from '../app/api/contact/cuerpo.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');

const peticion = (texto, { contentLength } = {}) => {
  const bytes = new TextEncoder().encode(texto);
  const headers = new Headers();
  if (contentLength !== undefined) headers.set('content-length', String(contentLength));
  return {
    headers,
    body: new ReadableStream({
      start(controlador) {
        controlador.enqueue(bytes);
        controlador.close();
      },
    }),
  };
};

test('lee y decodifica un cuerpo pequeño', async () => {
  assert.equal(await leerCuerpoLimitado(peticion('hola, ñ'), 10_000), 'hola, ñ');
});

test('mide bytes, no unidades UTF-16: 6.000 eñes no caben en 10.000 bytes', async () => {
  const texto = 'ñ'.repeat(6000); // 6.000 caracteres, 12.000 bytes
  assert.ok(texto.length < 10_000);
  await assert.rejects(leerCuerpoLimitado(peticion(texto), 10_000), CuerpoDemasiadoGrande);
});

test('el tope es inclusivo: 10.000 bytes exactos pasan', async () => {
  const texto = 'ñ'.repeat(5000);
  assert.equal(new TextEncoder().encode(texto).byteLength, 10_000);
  assert.equal(await leerCuerpoLimitado(peticion(texto), 10_000), texto);
});

test('deja de leer en cuanto pasa del tope', async () => {
  let trozosLeidos = 0;
  const cuerpo = new ReadableStream({
    pull(controlador) {
      trozosLeidos += 1;
      if (trozosLeidos > 20) return controlador.close();
      controlador.enqueue(new Uint8Array(4096));
    },
  });
  await assert.rejects(
    leerCuerpoLimitado({ headers: new Headers(), body: cuerpo }, 10_000),
    CuerpoDemasiadoGrande,
  );
  assert.ok(trozosLeidos < 20, `se leyó el cuerpo entero (${trozosLeidos} trozos)`);
  assert.ok(trozosLeidos <= 5, `se leyó de más antes de cortar (${trozosLeidos} trozos)`);
});

test('si content-length ya pasa del tope, no abre el cuerpo', async () => {
  let abierto = false;
  const cuerpo = {
    getReader() {
      abierto = true;
      throw new Error('no se debería abrir el cuerpo');
    },
  };
  const request = { headers: new Headers({ 'content-length': '99999' }), body: cuerpo };
  await assert.rejects(leerCuerpoLimitado(request, 10_000), CuerpoDemasiadoGrande);
  assert.equal(abierto, false);
});

test('la ruta de contacto usa el lector limitado y no request.text()', () => {
  const fuente = leer('app/api/contact/route.js');
  assert.match(fuente, /leerCuerpoLimitado\(request, LIMITE_BYTES\)/);
  assert.doesNotMatch(fuente, /await request\.text\(\)/);
  assert.match(fuente, /CuerpoDemasiadoGrande/);
});
