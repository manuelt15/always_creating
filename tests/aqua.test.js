import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const carpeta = new URL('../public/prototipos/aqua/', import.meta.url)
const html = readFileSync(new URL('index.html', carpeta), 'utf8')

// La CSP de producción no admite vídeo en data: (media-src cae en default-src 'self') y en
// desarrollo no hay CSP: incrustado se vería en local y no en la web.
test('el vídeo de la terminal es un archivo del propio sitio, no va incrustado', () => {
  assert.doesNotMatch(html, /data:(video|audio|font)\//)
  const src = html.match(/<video\b[^>]*\ssrc="([^"]+)"/)?.[1]
  assert.equal(src, 'terminal.mp4')
  assert.ok(existsSync(new URL(src, carpeta)), src)
})

test('Aqua no pide nada a otros sitios', () => {
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//)
  assert.doesNotMatch(html, /url\(\s*["']?(?:https?:)?\/\//)
})
