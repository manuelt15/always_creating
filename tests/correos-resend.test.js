// lib/resend.js con el SDK sustituido. Aquí se miran las constantes reales: el doble de
// '@/lib/resend' que usan las rutas las redeclara, así que taparía un cambio de dirección.
process.env.AC_DOBLE_RESEND = '1'
process.env.FROM_EMAIL = 'contacto@alwayscreating.test'
process.env.NOTIFY_EMAIL = 'avisos@alwayscreating.test'

const { test, beforeEach } = await import('node:test')
const assert = (await import('node:assert/strict')).default
const { sendEmail, FROM_EMAIL, NOTIFY_EMAIL } = await import('../lib/resend.js')
const { reiniciar, estado } = await import('./dobles/estado.mjs')

beforeEach(() => {
  reiniciar()
})

test('el remitente y el aviso salen de FROM_EMAIL y NOTIFY_EMAIL', () => {
  assert.equal(FROM_EMAIL, 'contacto@alwayscreating.test')
  assert.equal(NOTIFY_EMAIL, 'avisos@alwayscreating.test')
})

test('sendEmail manda desde FROM_EMAIL', async () => {
  await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  assert.equal(estado.sdkLlamadas.length, 1)
  assert.equal(estado.sdkLlamadas[0].from, FROM_EMAIL)
  assert.equal(estado.sdkLlamadas[0].to, 'ana@example.com')
})

test('si el SDK lanza, sendEmail devuelve ok:false en vez de propagar', async () => {
  estado.sdkLanza = new Error('sin red')
  const resultado = await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  assert.equal(resultado.ok, false)
  assert.match(resultado.error.message, /sin red/)
})

test('sendEmail pasa la clave de idempotencia al SDK como opción del envío', async () => {
  await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' }, { idempotencyKey: 'clave-1' })
  assert.deepEqual(estado.sdkOpciones[0], { idempotencyKey: 'clave-1' })
  assert.equal(estado.sdkLlamadas[0].idempotencyKey, undefined, 'la clave no va en el cuerpo')
})

test('sendEmail sin clave no manda opciones al SDK', async () => {
  await sendEmail({ to: 'ana@example.com', subject: 'x', html: 'x' })
  assert.equal(estado.sdkOpciones[0], undefined)
})
