// Arnés de mutaciones: aplica cada mutante del gate de calidad, corre la suite y
// comprueba que se pone en rojo. Restaura siempre el fichero antes de seguir.
//
//   npm run mutaciones            (todos)
//   npm run mutaciones -- --solo crlf
//
// Un mutante que sobrevive significa que ningún test ejecuta el comportamiento que
// rompe. El único equivalente conocido (utf16) se explica en su entrada: mide con
// `value.length` en vez de `value.byteLength`, y para un Uint8Array ambos son iguales.
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')

const MUTANTES = [
  {
    id: 'headers-source',
    file: 'next.config.mjs',
    desc: 'aplica cabeceras solo a la home',
    old: "return [{ source: '/(.*)', headers: cabeceras }]",
    new: "return [{ source: '/', headers: cabeceras }]",
  },
  {
    id: 'hsts-weak',
    file: 'next.config.mjs',
    desc: 'HSTS sin includeSubDomains',
    old: "value: 'max-age=63072000; includeSubDomains'",
    new: "value: 'max-age=63072000'",
  },
  {
    id: 'csp-eval',
    file: 'next.config.mjs',
    desc: 'CSP admite unsafe-eval y un CDN externo',
    old: "\"script-src 'self' 'unsafe-inline'\",",
    new: "\"script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.example.net\",",
  },
  {
    id: 'csp-form',
    file: 'next.config.mjs',
    desc: 'CSP sin form-action',
    old: "  \"form-action 'self'\",\n",
    new: '',
  },
  {
    id: 'csp-frame-self',
    file: 'next.config.mjs',
    desc: 'CSP permite enmarcar el sitio',
    old: "\"frame-ancestors 'none'\",",
    new: "\"frame-ancestors 'self'\",",
  },
  {
    id: 'every-some',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'basta un envio bueno para dar por entregado',
    old: 'resultados.every(',
    new: 'resultados.some(',
  },
  {
    id: 'drop-ok-flag',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'no mira el ok de sendEmail',
    old: "resultado.status === 'fulfilled' && resultado.value?.ok === true",
    new: "resultado.status === 'fulfilled'",
  },
  {
    id: 'crlf',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'no sanea saltos de linea del nombre',
    old: "String(doc.name).replace(/[\\r\\n]+/g, ' ')",
    new: 'String(doc.name)',
  },
  {
    id: 'kind-confirm',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'asunto de confirmacion generico',
    old: 'subject: `${tipo} ha llegado, always creating`,',
    new: "subject: 'Tu mensaje ha llegado, always creating',",
  },
  {
    id: 'kind-owner',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'asunto del aviso sin tipo ni experimento',
    old: "subject: `${doc.kind === 'comment' ? 'Comentario' : 'Idea'} de ${nombre}${about ? `, sobre ${about}` : ''}`,",
    new: 'subject: `Mensaje de ${nombre}`,',
  },
  {
    id: 'owner-to-self',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'el aviso va al remitente',
    old: 'to: destinatarioAviso,',
    new: 'to: doc.email,',
  },
  {
    id: 'owner-to-literal',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'el aviso va a una direccion fija',
    old: 'to: destinatarioAviso,',
    new: "to: 'dueno@example.com',",
  },
  {
    id: 'route-destino-hardcoded',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la ruta ignora NOTIFY_EMAIL y usa otra direccion',
    old: 'destinatarioAviso: NOTIFY_EMAIL,',
    new: "destinatarioAviso: 'aviso@example.org',",
  },
  {
    id: 'route-doc',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la ruta pasa el doc viejo',
    old: 'doc: confirmado,',
    new: 'doc,',
  },
  {
    id: 'reopen-all',
    file: 'app/api/contact/confirm/route.js',
    desc: 'un fallo reabre TODOS los mensajes',
    old: '{ _id: confirmado._id },\n        { confirmado: false, confirmadoEn: null },',
    new: '{},\n        { confirmado: false, confirmadoEn: null },',
  },
  {
    id: 'reopen-dead',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el token no se reabre: el update queda comentado',
    old: '      await ContactMessage.updateOne(\n        { _id: confirmado._id },\n        { confirmado: false, confirmadoEn: null },\n      )',
    new: '      // await ContactMessage.updateOne({ _id: confirmado._id }, { confirmado: false, confirmadoEn: null })',
  },
  {
    id: 'no-cancel',
    file: 'app/api/contact/cuerpo.js',
    desc: 'no cancela el flujo al pasarse',
    old: '        await lector.cancel().catch(() => {});\n',
    new: '',
  },
  {
    id: 'no-release',
    file: 'app/api/contact/cuerpo.js',
    desc: 'no libera el lock del lector',
    old: '    lector.releaseLock();\n',
    new: '',
  },
  {
    id: 'first-chunk',
    file: 'app/api/contact/cuerpo.js',
    desc: 'devuelve solo el primer trozo',
    old: '  const bytes = new Uint8Array(total);\n  let posicion = 0;\n  for (const trozo of trozos) {\n    bytes.set(trozo, posicion);\n    posicion += trozo.byteLength;\n  }\n  return new TextDecoder().decode(bytes);',
    new: '  return new TextDecoder().decode(trozos[0]);',
  },
  {
    id: 'utf16',
    file: 'app/api/contact/cuerpo.js',
    desc: 'mide unidades UTF-16 en vez de bytes',
    old: 'total += value?.byteLength || 0;',
    new: 'total += value?.length || 0;',
    equivalente: true,
    motivo:
      'En un Uint8Array, length y byteLength son siempre iguales: el mutante no cambia ' +
      'el comportamiento de ningún cuerpo real, así que ningún test puede distinguirlo.',
  },
  {
    id: 'no-bodyguard',
    file: 'app/api/contact/cuerpo.js',
    desc: 'sin cuerpo revienta en vez de devolver vacio',
    old: "  if (!request.body) return '';\n\n",
    new: '',
  },
  {
    id: 'route-413-500',
    file: 'app/api/contact/route.js',
    desc: 'cuerpo grande responde 500',
    old: "return NextResponse.json({ error: 'Message too long' }, { status: 413 })",
    new: "return NextResponse.json({ error: 'Message too long' }, { status: 500 })",
  },
  {
    id: 'route-dead-413',
    file: 'app/api/contact/route.js',
    desc: 'el 413 nunca se alcanza',
    old: 'if (err instanceof CuerpoDemasiadoGrande) {',
    new: 'if (err instanceof CuerpoDemasiadoGrande && false) {',
  },
  {
    id: 'destino-dead',
    file: 'app/api/contact/route.js',
    desc: 'el limite por destinatario no se aplica',
    old: '    if (!destino.ok) {',
    new: '    if (!destino.ok && false) {',
  },
  {
    id: 'destino-limit-wrong',
    file: 'app/api/contact/route.js',
    desc: 'el destino usa limite 5',
    old: '      limite: LIMITE_POR_DESTINO,',
    new: '      limite: 5,',
  },
  {
    id: 'global-default',
    file: 'app/api/contact/route.js',
    desc: 'el global usa el limite por defecto (5)',
    old: "    const global = comprobarLimite('contacto:global', {\n      limite: LIMITE_GLOBAL,\n      ventanaMs: VENTANA_GLOBAL_MS,\n    })",
    new: "    const global = comprobarLimite('contacto:global')",
  },
  {
    id: 'global-limit-1000',
    file: 'lib/rate-limit.js',
    desc: 'tope global 25x mayor',
    old: 'export const LIMITE_GLOBAL = 40;',
    new: 'export const LIMITE_GLOBAL = 1000;',
  },
  {
    id: 'destino-window-10min',
    file: 'lib/rate-limit.js',
    desc: 'ventana de destino de 10 minutos',
    old: 'export const VENTANA_DESTINO_MS = 60 * 60 * 1000;',
    new: 'export const VENTANA_DESTINO_MS = 10 * 60 * 1000;',
  },
  {
    id: 'name-trim',
    file: 'lib/validation.js',
    desc: 'el tope de nombre mide sin espacios exteriores',
    old: '  if (name.length > MAX_NAME) {',
    new: '  if (name.trim().length > MAX_NAME) {',
  },
  {
    id: 'email-raw-length',
    file: 'lib/validation.js',
    desc: 'el tope de correo cuenta espacios exteriores',
    old: '  if (email.trim().length > MAX_EMAIL) {',
    new: '  if (email.length > MAX_EMAIL) {',
  },
  {
    id: 'message-trim',
    file: 'lib/validation.js',
    desc: 'el tope de mensaje mide sin espacios exteriores',
    old: '  if (message.length > MAX_MESSAGE) {',
    new: '  if (message.trim().length > MAX_MESSAGE) {',
  },
  {
    id: 'script-filter',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'el bulkWrite pisa vencimientos ya puestos',
    old: 'filter: { _id: id, vencimiento: null },',
    new: 'filter: { _id: id },',
  },
  {
    id: 'script-no-index',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'no crea el indice TTL',
    old: '    await ContactMessage.createIndexes()',
    new: '    // await ContactMessage.createIndexes()',
  },
  {
    id: 'script-always-apply',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la simulacion escribe siempre',
    old: "const aplicar = process.argv.includes('--aplicar')",
    new: 'const aplicar = true',
  },
  {
    id: 'verif-envio-siempre-falla',
    file: 'app/api/contact/route.js',
    desc: 'toda alta responde 502 y borra la fila',
    old: '    // Sin el correo no hay enlace',
    new: '    envio.ok = false\n\n    // Sin el correo no hay enlace',
  },
  {
    id: 'verif-dead-delete',
    file: 'app/api/contact/route.js',
    desc: 'nunca borra la fila huerfana',
    old: '      await ContactMessage.deleteOne({ _id: mensaje._id })',
    new: '      if (process.env.NUNCA) await ContactMessage.deleteOne({ _id: mensaje._id })',
  },
  {
    id: 'plan-id',
    file: 'lib/conservacion-mensajes.js',
    desc: 'el plan usa doc.id en vez de _id',
    old: '({ id: doc._id, vencimiento:',
    new: '({ id: doc.id, vencimiento:',
  },
  {
    id: 'utf16-real',
    file: 'app/api/contact/cuerpo.js',
    desc: 'mide caracteres decodificados en vez de bytes',
    old: 'total += value?.byteLength || 0;',
    new: 'total += new TextDecoder().decode(value).length;',
  },
  {
    id: 'contentlength-inclusivo',
    file: 'app/api/contact/cuerpo.js',
    desc: 'rechaza un content-length exactamente igual al tope',
    old: 'declarado > maxBytes',
    new: 'declarado >= maxBytes',
  },
]

function correrSuite() {
  const resultado = spawnSync('npm', ['test'], {
    cwd: raiz,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, NO_COLOR: '1' },
  })
  return { ok: resultado.status === 0, salida: `${resultado.stdout || ''}${resultado.stderr || ''}` }
}

const solo = process.argv.includes('--solo')
  ? process.argv[process.argv.indexOf('--solo') + 1]
  : null
const seleccion = solo ? MUTANTES.filter((m) => m.id === solo) : MUTANTES

if (seleccion.length === 0) {
  console.error(`No hay ningún mutante con id "${solo}"`)
  process.exit(2)
}

const filas = []
let problemas = 0

for (const mutante of seleccion) {
  const ruta = join(raiz, mutante.file)
  const original = readFileSync(ruta, 'utf8')

  if (!original.includes(mutante.old)) {
    filas.push({ ...mutante, estado: 'NO APLICA' })
    problemas += 1
    console.log(`NO APLICA  ${mutante.id} (no se encuentra el fragmento en ${mutante.file})`)
    continue
  }

  const mutado = original.replace(mutante.old, mutante.new)
  let estado
  try {
    writeFileSync(ruta, mutado)
    const { ok } = correrSuite()
    estado = ok ? 'SOBREVIVE' : 'MUERTO'
  } finally {
    writeFileSync(ruta, original)
    if (readFileSync(ruta, 'utf8') !== original) {
      console.error(`RESTAURACIÓN FALLIDA en ${mutante.file}`)
      process.exit(2)
    }
  }

  if (estado === 'SOBREVIVE' && mutante.equivalente) estado = 'EQUIVALENTE'
  if (estado === 'SOBREVIVE' || estado === 'NO APLICA') problemas += 1
  filas.push({ ...mutante, estado })
  console.log(`${estado.padEnd(11)} ${mutante.id}`)
}

const ancho = Math.max(...filas.map((f) => f.id.length), 4)
console.log('')
console.log('| mutante'.padEnd(ancho + 10) + '| fichero | resultado |')
console.log(`|${'-'.repeat(ancho + 9)}|---------|-----------|`)
for (const fila of filas) {
  console.log(`| ${fila.id.padEnd(ancho)} | ${fila.file} | ${fila.estado} |`)
}

const muertos = filas.filter((f) => f.estado === 'MUERTO').length
const equivalentes = filas.filter((f) => f.estado === 'EQUIVALENTE').length
const sobreviven = filas.filter((f) => f.estado === 'SOBREVIVE').length
const noAplica = filas.filter((f) => f.estado === 'NO APLICA').length

console.log('')
console.log(
  `Total ${filas.length}: ${muertos} muertos, ${equivalentes} equivalentes, ` +
    `${sobreviven} supervivientes, ${noAplica} sin aplicar.`,
)
for (const fila of filas.filter((f) => f.estado === 'EQUIVALENTE')) {
  console.log(`Equivalente ${fila.id}: ${fila.motivo}`)
}

process.exit(problemas > 0 ? 1 : 0)
