// Arnés de mutaciones: aplica cada mutante del gate de calidad, corre la suite y
// comprueba que se pone en rojo por una aserción, no por un entorno roto.
//
//   npm run mutaciones            (todos)
//   npm run mutaciones -- --solo crlf
//
// Antes de mutar exige árbol limpio y suite verde. Un mutante solo cuenta como MUERTO
// si la suite falla con al menos un test nombrado; si no llega a arrancar (npm fuera
// del PATH, SyntaxError, módulo sin resolver), el arnés aborta con exit 2 en vez de
// fingir que el mutante murió.
import { readFileSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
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
    old: "    const global = await comprobarLimite('contacto:global', {\n      limite: LIMITE_GLOBAL,\n      ventanaMs: VENTANA_GLOBAL_MS,\n    })",
    new: "    const global = await comprobarLimite('contacto:global')",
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
    old: '  if (nombre.length > MAX_NAME) {',
    new: '  if (nombre.trim().length > MAX_NAME) {',
  },
  {
    id: 'email-raw-length',
    file: 'lib/validation.js',
    desc: 'el tope de correo cuenta espacios exteriores',
    old: '  if (limpio.trim().length > MAX_EMAIL) {',
    new: '  if (limpio.length > MAX_EMAIL) {',
  },
  {
    id: 'message-trim',
    file: 'lib/validation.js',
    desc: 'el tope de mensaje mide sin espacios exteriores',
    old: '  if (mensaje.length > MAX_MESSAGE) {',
    new: '  if (mensaje.trim().length > MAX_MESSAGE) {',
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
  {
    id: 'sin-validate',
    file: 'app/api/contact/route.js',
    desc: 'el POST no valida el cuerpo',
    old: '    if (!validation.ok) {',
    new: '    if (!validation.ok && false) {',
  },
  {
    id: 'json-500',
    file: 'app/api/contact/route.js',
    desc: 'JSON malformado responde 500',
    old: "      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })",
    new: "      return NextResponse.json({ error: 'Invalid JSON' }, { status: 500 })",
  },
  {
    id: 'sin-confirmado-guard',
    file: 'app/api/contact/confirm/route.js',
    desc: 'entrega aunque otra peticion haya consumido el token',
    old: '    if (!confirmado) {\n      return pagina(request, \'usado\')\n    }',
    new: '    if (!confirmado && false) {\n      return pagina(request, \'usado\')\n    }',
  },
  {
    id: 'findone-token-only',
    file: 'app/api/contact/confirm/route.js',
    desc: 'busca el token sin exigir confirmado:false',
    old: 'ContactMessage.findOne({ token, confirmado: false })',
    new: 'ContactMessage.findOne({ token })',
  },
  {
    id: 'from-const',
    file: 'lib/resend.js',
    desc: 'el remitente ignora FROM_EMAIL',
    old: "export const FROM_EMAIL  = process.env.FROM_EMAIL  || 'onboarding@resend.dev'",
    new: "export const FROM_EMAIL  = 'onboarding@resend.dev'",
  },
  {
    id: 'notify-const',
    file: 'lib/resend.js',
    desc: 'el aviso ignora NOTIFY_EMAIL',
    old: "export const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'contact.manueltorres@gmail.com'",
    new: "export const NOTIFY_EMAIL = 'avisos@otro-sitio.test'",
  },
  {
    id: 'catch-sdk',
    file: 'lib/resend.js',
    desc: 'un SDK que lanza se propaga en vez de devolver ok:false',
    old: "  } catch (err) {\n    console.error('Fallo al enviar un correo:', err.name)\n    return { ok: false, error: err }\n  }",
    new: '  } catch (err) {\n    throw err\n  }',
  },
]

// Marcas de que la suite no llegó a ejecutar aserciones: un mutante con esto no está
// muerto, está roto el arnés.
const SENALES_DE_ENTORNO = [
  { re: /SyntaxError/, etiqueta: 'SyntaxError' },
  { re: /ERR_MODULE_NOT_FOUND/, etiqueta: 'ERR_MODULE_NOT_FOUND' },
  { re: /Cannot find module/, etiqueta: 'Cannot find module' },
  { re: /Cannot find package/, etiqueta: 'Cannot find package' },
]

// La suite se lanza sin bloquear el bucle: con spawnSync, un Ctrl-C durante la espera
// no llega al manejador hasta que el hijo termina. Aquí el hijo va en su propio grupo
// para poder pararlo entero desde la señal.
let hijo = null

function matarHijo(senal) {
  if (!hijo) return
  try {
    process.kill(-hijo.pid, senal)
  } catch {
    // ya terminó
  }
}

function correrSuite() {
  return new Promise((resolver) => {
    const proceso = spawn('npm', ['test'], {
      cwd: raiz,
      env: { ...process.env, NO_COLOR: '1' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    hijo = proceso
    let salida = ''
    let resuelto = false
    const terminar = (veredicto) => {
      if (resuelto) return
      resuelto = true
      hijo = null
      resolver(veredicto)
    }

    proceso.stdout.setEncoding('utf8')
    proceso.stdout.on('data', (trozo) => {
      salida += trozo
    })
    proceso.stderr.setEncoding('utf8')
    proceso.stderr.on('data', (trozo) => {
      salida += trozo
    })

    const temporizador = setTimeout(() => {
      matarHijo('SIGKILL')
      terminar({ status: null, salida, errorDeArranque: 'tiempo agotado' })
    }, 120_000)

    proceso.on('error', (err) => {
      clearTimeout(temporizador)
      terminar({ status: null, salida, errorDeArranque: err.code || 'spawn falló' })
    })
    proceso.on('close', (codigo, senal) => {
      clearTimeout(temporizador)
      terminar({
        status: codigo,
        salida,
        errorDeArranque: senal ? `la suite murió por ${senal}` : null,
      })
    })
  })
}

function contar(salida, clave) {
  const encontrado = salida.match(new RegExp(`^\\s*ℹ ${clave} (\\d+)\\s*$`, 'm'))
  return encontrado ? Number(encontrado[1]) : null
}

function analizar(salida) {
  const nombres = [
    ...new Set(
      [...salida.matchAll(/^\s*✖ (.+?) \(\d+(?:\.\d+)?(?:ms|s)\)$/gm)].map((m) => m[1].trim()),
    ),
  ]
  // Un ✖ que es solo el nombre del fichero de pruebas significa que no cargó, no que
  // una aserción fallara.
  const soloFicheros = nombres.every((nombre) => /\.(test|spec)\.[cm]?js$/.test(nombre))
  const entorno = SENALES_DE_ENTORNO.find((senal) => senal.re.test(salida))
  return {
    pass: contar(salida, 'pass'),
    fail: contar(salida, 'fail'),
    nombres,
    soloFicheros,
    entorno: entorno?.etiqueta || null,
  }
}

function clasificar({ status, salida, errorDeArranque }) {
  if (errorDeArranque || status === null) {
    return {
      estado: 'ARNES',
      motivo: `la suite no llegó a ejecutarse (${errorDeArranque || 'sin código de salida'}; ¿npm fuera del PATH?)`,
    }
  }
  const { fail, nombres, soloFicheros, entorno } = analizar(salida)
  if (entorno) {
    return { estado: 'ARNES', motivo: `la suite no cargó: ${entorno}` }
  }
  if (status === 0) return { estado: 'SOBREVIVE' }
  if (fail > 0 && nombres.length > 0 && !soloFicheros) {
    return { estado: 'MUERTO', test: nombres[0] }
  }
  if (fail > 0 && nombres.length > 0) {
    return { estado: 'ARNES', motivo: `la suite no cargó (${nombres.join(', ')})` }
  }
  return { estado: 'ARNES', motivo: 'la suite falló sin un test nombrado que lo explique' }
}

function estadoDelArbol() {
  const resultado = spawnSync('git', ['status', '--porcelain'], { cwd: raiz, encoding: 'utf8' })
  if (resultado.status !== 0) {
    return { ok: false, detalle: 'git status falló; sin control de versiones no se puede mutar con seguridad' }
  }
  return { ok: true, detalle: (resultado.stdout || '').trim() }
}

// Fichero mutado ahora mismo, con su contenido original para poder restaurarlo desde
// cualquier salida (incluidas las señales, que no pasan por el finally del bucle).
let enCurso = null

function restaurarEnCurso() {
  if (!enCurso) return
  const { ruta, original } = enCurso
  writeFileSync(ruta, original)
  if (readFileSync(ruta, 'utf8') !== original) {
    console.error(`RESTAURACIÓN FALLIDA en ${ruta}`)
    process.exit(2)
  }
  enCurso = null
}

function salirPorSenal(senal) {
  matarHijo(senal)
  if (enCurso) console.error(`\n${senal}: restauro ${enCurso.relativa} antes de salir.`)
  try {
    restaurarEnCurso()
  } catch (err) {
    console.error(`RESTAURACIÓN FALLIDA: ${err.message}`)
    process.exit(2)
  }
  process.exit(130)
}

process.on('SIGINT', () => salirPorSenal('SIGINT'))
process.on('SIGTERM', () => salirPorSenal('SIGTERM'))
process.on('exit', restaurarEnCurso)

const solo = process.argv.includes('--solo')
  ? process.argv[process.argv.indexOf('--solo') + 1]
  : null
const seleccion = solo ? MUTANTES.filter((m) => m.id === solo) : MUTANTES

if (seleccion.length === 0) {
  console.error(`No hay ningún mutante con id "${solo}"`)
  process.exit(2)
}

const arbol = estadoDelArbol()
if (!arbol.ok) {
  console.error(arbol.detalle)
  process.exit(2)
}
if (arbol.detalle) {
  console.error('El árbol no está limpio. El arnés muta ficheros y necesita partir del árbol tal cual:\n')
  console.error(arbol.detalle)
  console.error('\nGuarda o descarta esos cambios y vuelve a lanzarlo.')
  process.exit(2)
}

console.log('Línea base: la suite sobre el árbol limpio...')
const base = await correrSuite()
const analisisBase = analizar(base.salida)
if (base.status === null || analisisBase.fail !== 0 || analisisBase.entorno) {
  console.error('Línea base en rojo: no se muta nada hasta que la suite esté verde.')
  if (base.status === null) {
    console.error(`  la suite no llegó a ejecutarse (${base.errorDeArranque || 'sin código de salida'}; ¿npm fuera del PATH?)`)
  } else if (analisisBase.entorno) {
    console.error(`  la suite no cargó: ${analisisBase.entorno}`)
  } else {
    console.error(`  pass ${analisisBase.pass ?? '?'} · fail ${analisisBase.fail ?? '?'}`)
    for (const nombre of analisisBase.nombres.filter((n) => !/\.(test|spec)\.[cm]?js$/.test(n))) {
      console.error(`  ✖ ${nombre}`)
    }
    if (analisisBase.nombres.length === 0) console.error('  la suite falló sin un test nombrado que lo explique')
  }
  process.exit(2)
}
console.log(`Línea base verde: ${analisisBase.pass} tests en verde.`)

const filas = []
let fallosDeArmes = 0
let supervivientes = 0

for (const mutante of seleccion) {
  const ruta = join(raiz, mutante.file)
  const original = readFileSync(ruta, 'utf8')

  if (!original.includes(mutante.old)) {
    console.log(`NO APLICA  ${mutante.id} (no se encuentra el fragmento en ${mutante.file})`)
    filas.push({ ...mutante, estado: 'NO APLICA' })
    fallosDeArmes += 1
    continue
  }

  let veredicto
  try {
    enCurso = { ruta, relativa: mutante.file, original }
    writeFileSync(ruta, original.replace(mutante.old, mutante.new))
    veredicto = clasificar(await correrSuite())
  } finally {
    restaurarEnCurso()
  }

  if (veredicto.estado === 'ARNES') {
    console.error(`FALLO DEL ARNÉS en ${mutante.id}: ${veredicto.motivo}`)
    console.error('El mutante no demuestra nada hasta que la suite arranque y falle por una aserción.')
    process.exit(2)
  }

  if (veredicto.estado === 'SOBREVIVE') supervivientes += 1
  filas.push({ ...mutante, estado: veredicto.estado, test: veredicto.test })
  console.log(
    `${veredicto.estado.padEnd(11)} ${mutante.id}` +
      (veredicto.test ? `  (por «${veredicto.test}»)` : ''),
  )
}

const limpio = estadoDelArbol()
if (!limpio.ok) {
  console.error(limpio.detalle)
  process.exit(2)
}
if (limpio.detalle) {
  console.error('El árbol no quedó limpio después de las mutaciones:\n')
  console.error(limpio.detalle)
  process.exit(2)
}

const ancho = Math.max(...filas.map((f) => f.id.length), 4)
console.log('')
console.log('| mutante'.padEnd(ancho + 10) + '| fichero | resultado |')
console.log(`|${'-'.repeat(ancho + 9)}|---------|-----------|`)
for (const fila of filas) {
  console.log(`| ${fila.id.padEnd(ancho)} | ${fila.file} | ${fila.estado} |`)
}

const muertos = filas.filter((f) => f.estado === 'MUERTO').length
const noAplica = filas.filter((f) => f.estado === 'NO APLICA').length

console.log('')
console.log(
  `Total ${filas.length}: ${muertos} muertos, ${supervivientes} supervivientes, ` +
    `${noAplica} sin aplicar.`,
)

process.exit(fallosDeArmes > 0 ? 2 : supervivientes > 0 ? 1 : 0)
