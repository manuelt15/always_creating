import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fuente = readFileSync(join(root, 'app/api/contact/route.js'), 'utf8');

test('el alta solo responde 201 si el correo de verificación salió', () => {
  const desdeElAlta = fuente.slice(fuente.indexOf('const mensaje = await ContactMessage.create'));
  const envio = desdeElAlta.indexOf('const envio = await sendEmail');
  const fallo = desdeElAlta.indexOf('if (!envio.ok)');
  const ok = desdeElAlta.indexOf('status: 201');
  assert.ok(envio > -1, 'la ruta tiene que recoger el resultado del envío');
  assert.ok(fallo > envio, 'la ruta tiene que mirar si el envío falló');
  assert.ok(ok > fallo, 'el 201 va después de comprobar el envío');
});

test('si el correo de verificación falla, no queda una fila huérfana', () => {
  const desdeElAlta = fuente.slice(fuente.indexOf('const mensaje = await ContactMessage.create'));
  const fallo = desdeElAlta.indexOf('if (!envio.ok)');
  assert.ok(fallo > -1);
  const bloque = desdeElAlta.slice(fallo, desdeElAlta.indexOf('status: 201'));
  assert.match(bloque, /deleteOne\(\{ _id: mensaje\._id \}\)/);
  assert.match(bloque, /status: 502/);
});
