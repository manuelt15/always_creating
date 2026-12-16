import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entregarConfirmacion, construirCorreos } from '../app/api/contact/confirm/entrega.js'

const doc = {
  _id: 'abc',
  name: 'Ana',
  email: 'ana@example.com',
  message: 'Hola',
  kind: 'comment',
  about: 'campo-dither',
}
const siteUrl = 'https://example.com'
const destinatarioAviso = 'avisos@alwayscreating.test'

test('construye el correo de la persona y el aviso al dueño', () => {
  const [paraLaPersona, paraElDueno] = construirCorreos({ doc, siteUrl, destinatarioAviso })
  assert.equal(paraLaPersona.to, doc.email)
  assert.match(paraLaPersona.html, /Hola/)
  assert.equal(paraElDueno.to, destinatarioAviso)
  assert.equal(paraElDueno.replyTo, doc.email)
  assert.match(paraElDueno.subject, /Ana/)
  assert.match(paraElDueno.html, /Hola/)
})

test('el asunto de la persona distingue idea de comentario', () => {
  const [comentario] = construirCorreos({ doc, siteUrl, destinatarioAviso })
  const [idea] = construirCorreos({ doc: { ...doc, kind: 'idea' }, siteUrl, destinatarioAviso })
  assert.match(comentario.subject, /Tu comentario ha llegado/)
  assert.match(idea.subject, /Tu idea ha llegado/)
})

test('el asunto del aviso lleva el tipo y el experimento', () => {
  const [, aviso] = construirCorreos({ doc, siteUrl, destinatarioAviso })
  assert.match(aviso.subject, /^Comentario de Ana/)
  assert.match(aviso.subject, /sobre Campo dither/)
  const [, avisoIdea] = construirCorreos({ doc: { ...doc, kind: 'idea' }, siteUrl, destinatarioAviso })
  assert.match(avisoIdea.subject, /^Idea de Ana/)
})

test('el nombre con saltos de línea no rompe el asunto del aviso', () => {
  const [, aviso] = construirCorreos({
    doc: { ...doc, name: 'Ana\r\nBcc: intruso@example.com' },
    siteUrl,
    destinatarioAviso,
  })
  assert.doesNotMatch(aviso.subject, /[\r\n]/)
  assert.match(aviso.subject, /Ana Bcc: intruso@example\.com/)
})

test('los dos envíos correctos cuentan como entrega', async () => {
  const enviados = []
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async (pedido) => {
      enviados.push(pedido)
      return { ok: true, id: 'x' }
    },
  })
  assert.equal(ok, true)
  assert.equal(enviados.length, 2)
  assert.equal(enviados[1].to, destinatarioAviso)
})

test('un envío rechazado invalida la entrega', async () => {
  let llamadas = 0
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async () => {
      llamadas += 1
      return llamadas === 1 ? { ok: true } : { ok: false, error: new Error('rechazado') }
    },
  })
  assert.equal(ok, false)
})

test('un envío que lanza también invalida la entrega', async () => {
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async () => {
      throw new Error('sin red')
    },
  })
  assert.equal(ok, false)
})

test('cada correo que sale se marca por separado; el que ya constaba no se reenvía', async () => {
  const marcas = []
  const enviados = []
  const ok = await entregarConfirmacion({
    doc: { ...doc, copiaEnviadaEn: new Date() },
    siteUrl,
    destinatarioAviso,
    enviar: async (pedido) => {
      enviados.push(pedido.to)
      return { ok: true }
    },
    marcar: async (campo) => marcas.push(campo),
  })
  assert.equal(ok, true)
  assert.deepEqual(enviados, [destinatarioAviso])
  assert.deepEqual(marcas, ['avisoEnviadoEn'])
})

test('un correo rechazado no se marca y el que salió sí', async () => {
  const marcas = []
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async (pedido) => (pedido.to === destinatarioAviso ? { ok: false } : { ok: true }),
    marcar: async (campo) => marcas.push(campo),
  })
  assert.equal(ok, false)
  assert.deepEqual(marcas, ['copiaEnviadaEn'])
})

test('si falla el marcado, el correo que salió sigue contando como enviado', async () => {
  const ok = await entregarConfirmacion({
    doc,
    siteUrl,
    destinatarioAviso,
    enviar: async () => ({ ok: true }),
    marcar: async () => {
      throw new Error('base caída')
    },
  })
  assert.equal(ok, true)
})

test('cada envío lleva una clave de idempotencia distinta y estable', async () => {
  const claves = []
  const enviar = async (pedido, opciones) => {
    claves.push(opciones.idempotencyKey)
    return { ok: true }
  }
  await entregarConfirmacion({ doc, siteUrl, destinatarioAviso, enviar })
  await entregarConfirmacion({ doc, siteUrl, destinatarioAviso, enviar })
  assert.equal(new Set(claves).size, 2)
  assert.deepEqual(claves.slice(0, 2), claves.slice(2))
  assert.ok(claves.every((c) => c.includes('abc')))
})
