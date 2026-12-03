import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'production';
const config = (await import('../next.config.mjs?produccion')).default;
const reglas = await config.headers();
const cabeceras = Object.fromEntries(
  reglas.flatMap((regla) => regla.headers).map(({ key, value }) => [key.toLowerCase(), value]),
);

test('todas las respuestas llevan las cabeceras de seguridad', () => {
  assert.ok(reglas.length > 0);
  assert.equal(cabeceras['x-content-type-options'], 'nosniff');
  assert.equal(cabeceras['x-frame-options'], 'DENY');
  assert.equal(cabeceras['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(cabeceras['strict-transport-security'], /max-age=\d{7,}/);
  assert.match(cabeceras['permissions-policy'], /camera=\(\)/);
  assert.match(cabeceras['permissions-policy'], /geolocation=\(\)/);
});

test('la CSP cierra el marco y limita los orígenes', () => {
  assert.match(cabeceras['content-security-policy'], /default-src 'self'/);
  assert.match(cabeceras['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(cabeceras['content-security-policy'], /object-src 'none'/);
});

test('en desarrollo no se impone la CSP, que rompería el HMR', async () => {
  process.env.NODE_ENV = 'development';
  const desarrollo = (await import('../next.config.mjs?desarrollo')).default;
  const reglasDesarrollo = await desarrollo.headers();
  const claves = reglasDesarrollo.flatMap((regla) => regla.headers).map((h) => h.key.toLowerCase());
  assert.doesNotMatch(claves.join(','), /content-security-policy/);
});
