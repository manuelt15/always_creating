// Hallazgo 007: el correo del remitente no puede abrir campos (?cc=, &bcc=) en un mailto.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateEmail } from '../lib/validation.js'
import { contactNotificationEmail } from '../lib/emails.js'

const MALICIOSO = 'a?subject=x&cc=y%40z.tld@dominio.tld'

test('la validación rechaza una dirección con ? & = % # , ; : o barras', () => {
  for (const mala of [
    MALICIOSO,
    'a?b@dominio.tld',
    'a&b@dominio.tld',
    'a=b@dominio.tld',
    'a%40b@dominio.tld',
    'a#b@dominio.tld',
    'a,b@dominio.tld',
    'a;b@dominio.tld',
    'a:b@dominio.tld',
    'a/b@dominio.tld',
    'a\\b@dominio.tld',
    'ana@dominio.tld?cc=x@y.tld',
  ]) {
    assert.equal(validateEmail(mala).ok, false, mala)
  }
})

test('las direcciones normales, con punto, guion y +, siguen pasando', () => {
  for (const buena of ['ana@example.com', 'ana.b+etiqueta@sub.example.co.uk', "o'brien@example.ie", 'a_b-c@example.com']) {
    assert.equal(validateEmail(buena).ok, true, buena)
  }
})

test('si llegara una dirección así al correo, los href no llevan ? ni & crudos', () => {
  const html = contactNotificationEmail({
    name: 'Ana',
    email: MALICIOSO,
    kind: 'idea',
    about: null,
    message: 'Hola',
    siteUrl: 'https://example.com',
  })
  const hrefs = [...html.matchAll(/href="mailto:([^"]*)"/g)].map((m) => m[1])
  assert.equal(hrefs.length, 2, 'el enlace del correo y el botón de responder')
  for (const href of hrefs) {
    assert.ok(!href.includes('?'), href)
    assert.ok(!href.includes('&'), href)
    assert.ok(!href.includes('='), href)
    assert.ok(!href.includes('#'), href)
  }
})

test('una dirección normal se enlaza igual que antes (con @ legible)', () => {
  const html = contactNotificationEmail({
    name: 'Ana',
    email: 'ana@example.com',
    kind: 'idea',
    about: null,
    message: 'Hola',
    siteUrl: 'https://example.com',
  })
  assert.equal(html.match(/href="mailto:ana@example\.com"/g).length, 2)
})

test('el href del mailto escapa también el HTML: el apóstrofo de una dirección legítima sale como entidad', () => {
  const html = contactNotificationEmail({
    name: 'Ana',
    email: "o'brien@example.ie",
    kind: 'idea',
    about: null,
    message: 'Hola',
    siteUrl: 'https://example.com',
  })
  const hrefs = [...html.matchAll(/href="mailto:([^"]*)"/g)].map((m) => m[1])
  assert.deepEqual(hrefs, ['o&#39;brien@example.ie', 'o&#39;brien@example.ie'])
})
