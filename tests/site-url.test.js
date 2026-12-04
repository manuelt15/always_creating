import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siteUrlDe } from '../lib/site-url.js'

function conEntorno(cambios, fn) {
  const previo = {}
  for (const clave of Object.keys(cambios)) {
    previo[clave] = process.env[clave]
    if (cambios[clave] === undefined) delete process.env[clave]
    else process.env[clave] = cambios[clave]
  }
  try {
    return fn()
  } finally {
    for (const [clave, valor] of Object.entries(previo)) {
      if (valor === undefined) delete process.env[clave]
      else process.env[clave] = valor
    }
  }
}

const peticion = new Request('https://always.test/api/contact')

test('en producción, sin NEXT_PUBLIC_SITE_URL falla cerrado', () => {
  conEntorno({ VERCEL_ENV: 'production', NEXT_PUBLIC_SITE_URL: undefined }, () => {
    assert.throws(() => siteUrlDe(peticion), /NEXT_PUBLIC_SITE_URL/)
  })
})

test('con NEXT_PUBLIC_SITE_URL quita la barra final', () => {
  conEntorno({ VERCEL_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://alwayscreating.es/' }, () => {
    assert.equal(siteUrlDe(peticion), 'https://alwayscreating.es')
  })
})

test('fuera de producción usa el origen de la petición', () => {
  conEntorno({ VERCEL_ENV: 'development', NEXT_PUBLIC_SITE_URL: undefined }, () => {
    assert.equal(siteUrlDe(peticion), 'https://always.test')
  })
})
