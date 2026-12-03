import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  contactVerifyEmail,
  contactConfirmationEmail,
  contactNotificationEmail,
} from '../lib/emails.js'
import { construirCorreos } from '../app/api/contact/confirm/entrega.js'

const ejemplo = {
  name: 'Ana <b>',
  email: 'ana@example.com',
  kind: 'comment',
  about: 'Campo dither',
  message: 'Hola & <script>',
  siteUrl: 'https://example.com',
}

test('los correos de después de confirmar escapan lo que escribe la persona', () => {
  for (const html of [contactConfirmationEmail(ejemplo), contactNotificationEmail(ejemplo)]) {
    assert.doesNotMatch(html, /<script>|Ana <b>/)
    assert.match(html, /Hola &amp; &lt;script&gt;/)
    assert.match(html, /https:\/\/example\.com\/email-band\.png/)
  }
})

test('el correo previo a confirmar no lleva nada escrito por quien envía', () => {
  const html = contactVerifyEmail({
    ...ejemplo,
    url: 'https://example.com/api/contact/confirm?token=abc',
  })
  assert.match(html, /token=abc/)
  assert.match(html, /Campo dither/)
  assert.doesNotMatch(html, /Ana|Hola|script/)
})

test('los fallos de Resend no pasan en silencio', async () => {
  process.env.AC_DOBLE_RESEND = '1'
  const { sendEmail } = await import('../lib/resend.js')
  const { reiniciar, estado } = await import('./dobles/estado.mjs')
  reiniciar()

  estado.respuestaSdk = { data: null, error: { name: 'validation_error', message: 'rechazado' } }
  const fallo = await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  assert.equal(fallo.ok, false)

  estado.respuestaSdk = { data: { id: '123' }, error: null }
  const bien = await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  assert.equal(bien.ok, true)
  assert.equal(bien.id, '123')
})

test('el aviso al dueño responde directamente a quien escribió', () => {
  const [, aviso] = construirCorreos({
    doc: { name: 'Ana', email: 'ana@example.com', message: 'Hola', kind: 'comment', about: null },
    siteUrl: 'https://example.com',
    destinatarioAviso: 'avisos@alwayscreating.test',
  })
  assert.equal(aviso.replyTo, 'ana@example.com')
})
