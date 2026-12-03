import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entregarConfirmacion, construirCorreos } from '../app/api/contact/confirm/entrega.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (ruta) => readFileSync(join(root, ruta), 'utf8');

const doc = {
  _id: 'abc',
  name: 'Ana',
  email: 'ana@example.com',
  message: 'Hola',
  kind: 'comment',
  about: 'campo-dither',
};
const siteUrl = 'https://example.com';
const destinatarioAviso = 'dueno@example.com';

test('construye el correo de la persona y el aviso al dueño', () => {
  const [paraLaPersona, paraElDueno] = construirCorreos({ doc, siteUrl, destinatarioAviso });
  assert.equal(paraLaPersona.to, doc.email);
  assert.match(paraLaPersona.html, /Hola/);
  assert.equal(paraElDueno.to, destinatarioAviso);
  assert.equal(paraElDueno.replyTo, doc.email);
  assert.match(paraElDueno.subject, /Ana/);
  assert.match(paraElDueno.html, /Hola/);
});

test('los dos envíos correctos cuentan como entrega', async () => {
  const enviados = [];
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async (pedido) => {
      enviados.push(pedido);
      return { ok: true, id: 'x' };
    },
  });
  assert.equal(ok, true);
  assert.equal(enviados.length, 2);
});

test('un envío rechazado invalida la entrega', async () => {
  let llamadas = 0;
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async () => {
      llamadas += 1;
      return llamadas === 1 ? { ok: true } : { ok: false, error: new Error('rechazado') };
    },
  });
  assert.equal(ok, false);
});

test('un envío que lanza también invalida la entrega', async () => {
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async () => {
      throw new Error('sin red');
    },
  });
  assert.equal(ok, false);
});

test('la confirmación no cierra el token si algún correo falló', () => {
  const fuente = leer('app/api/contact/confirm/route.js');
  assert.match(fuente, /entregarConfirmacion\(/);
  assert.match(fuente, /if \(!entregado\)/);
  assert.match(fuente, /confirmado: false, confirmadoEn: null/);
  const error = fuente.indexOf("pagina(request, 'error')");
  const ok = fuente.indexOf("pagina(request, 'ok')");
  assert.ok(error > -1 && ok > error, 'el fallo tiene que resolverse antes que el ok');
});
