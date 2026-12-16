// Los campos que hacen real la entrega de la ronda 2: cada correo se marca al salir y el
// reclamo de la entrega es lo que identifica al dueño. Los escribe confirm/route.js y
// confirm/entrega.js, pero mongoose va en modo estricto: en un update descarta los campos que
// el esquema no declara. El doble del modelo guarda cualquier campo, así que un campo que
// falte en el esquema no lo nota ninguna prueba de comportamiento: en producción la marca no
// se escribiría y el reintento reenviaría los dos correos sin que nada avise.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import ContactMessage from '../lib/models/ContactMessage.js'

const CAMPOS = ['copiaEnviadaEn', 'avisoEnviadoEn', 'entregaReclamadaEn']

test('el esquema declara la marca de cada correo y el reclamo de la entrega', () => {
  for (const campo of CAMPOS) {
    const ruta = ContactMessage.schema.path(campo)
    assert.ok(ruta, `el esquema tiene que declarar ${campo}: un update lo descartaría`)
    assert.equal(ruta.instance, 'Date', campo)
    assert.equal(ruta.defaultValue, null, campo)
  }
})

test('el modelo sigue en modo estricto: un campo fuera del esquema no se guarda', () => {
  assert.notEqual(ContactMessage.schema.options.strict, false)
  const doc = new ContactMessage({
    name: 'Ana',
    email: 'ana@example.com',
    message: 'Hola',
    tokenHash: 'h',
    avisoEnviadoEn: new Date(),
    campoQueNoExiste: 1,
  })
  assert.ok(doc.get('avisoEnviadoEn') instanceof Date)
  assert.equal(doc.get('campoQueNoExiste'), undefined)
})
