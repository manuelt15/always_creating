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
    old: "{ source: '/(.*)', headers: cabecerasSeguridad }",
    new: "{ source: '/', headers: cabecerasSeguridad }",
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
    desc: 'la regla general permite enmarcar el sitio (frame-ancestors self)',
    old: "marco('DENY', \"'none'\")",
    new: "marco('DENY', \"'self'\")",
  },
  {
    id: 'csp-frame-abierto',
    file: 'next.config.mjs',
    desc: '/prototipos se puede enmarcar desde cualquier origen (frame-ancestors *)',
    old: "marco('SAMEORIGIN', \"'self'\")",
    new: "marco('SAMEORIGIN', '*')",
  },
  {
    id: 'cabeceras-mayusculas',
    file: 'next.config.mjs',
    desc: 'las reglas de cabeceras vuelven a casar sin distinguir mayúsculas (/PROTOTIPOS/ enmarcable)',
    old: 'caseSensitiveRoutes: true',
    new: 'caseSensitiveRoutes: false',
  },
  {
    id: 'proxy-sin-mayusculas',
    file: 'proxy.js',
    desc: 'el proxy compara sin distinguir mayúsculas (/PROTOTIPOS/ pasa)',
    old: 'primero === RUTA_LITERAL',
    new: 'primero.toLowerCase() === RUTA_LITERAL',
  },
  {
    id: 'proxy-marco-abierto',
    file: 'proxy.js',
    desc: 'el 404 del proxy permite el marco del propio sitio',
    old: "'x-frame-options': 'DENY'",
    new: "'x-frame-options': 'SAMEORIGIN'",
  },
  {
    id: 'proxy-csp-self',
    file: 'proxy.js',
    desc: 'el 404 del proxy lleva frame-ancestors self',
    old: "frame-ancestors 'none'\"",
    new: "frame-ancestors 'self'\"",
  },
  {
    id: 'proxy-csp-default',
    file: 'proxy.js',
    desc: 'el 404 del proxy pierde default-src none',
    old: "\"default-src 'none'; frame-ancestors 'none'\"",
    new: "\"frame-ancestors 'none'\"",
  },
  {
    id: 'proxy-nosniff',
    file: 'proxy.js',
    desc: 'el 404 del proxy pierde x-content-type-options nosniff',
    old: "      'x-content-type-options': 'nosniff',\n",
    new: '',
  },
  {
    id: 'proxy-content-type',
    file: 'proxy.js',
    desc: 'el 404 del proxy no declara text/plain',
    old: "      'content-type': 'text/plain; charset=utf-8',\n",
    new: '',
  },
  {
    id: 'proxy-matcher-minusculas',
    file: 'proxy.js',
    desc: 'el matcher solo alcanza la grafía en minúsculas',
    old: "'/:segmento([pP][rR][oO][tT][oO][tT][iI][pP][oO][sS])/:resto*'",
    new: "'/prototipos/:resto*'",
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
    old: "if (respuesta?.ok !== true) return false;",
    new: "",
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
    old: 'updateOne(\n        suReclamo,',
    new: 'updateOne(\n        {},',
  },
  {
    id: 'reopen-dead',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el token no se reabre: el update queda comentado',
    old: '      const revertido = await ContactMessage.updateOne(\n        suReclamo,',
    new: '      const revertido = await Promise.resolve(\n        suReclamo,',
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
    id: 'ip-ventana-nueva-no-cuenta',
    file: 'app/api/contact/route.js',
    desc: 'si la ventana global se renueva entre la mirada y el cargo, no se cuenta el tope por IP en la nueva',
    old: 'if (ip && global.inicio !== miraGlobal.inicio) {',
    new: 'if (ip && false) {',
  },
  {
    id: 'ip-retry-after-sin-acotar',
    file: 'app/api/contact/route.js',
    desc: 'el Retry-After por IP no se acota al fin de la ventana global',
    old: 'String(Math.min(porIp.reintentarEn, hastaFinGlobal(inicio)))',
    new: 'String(porIp.reintentarEn)',
  },
  {
    id: 'ip-comparacion-inicio-igual',
    file: 'app/api/contact/route.js',
    desc: 'la ventana nueva se detecta con === : solo se recuenta la IP cuando NO se renovó',
    old: 'if (ip && global.inicio !== miraGlobal.inicio) {',
    new: 'if (ip && global.inicio === miraGlobal.inicio) {',
  },
  {
    id: 'ip-recuenta-clave-vieja',
    file: 'app/api/contact/route.js',
    desc: 'la recuenta cuenta la IP en la ventana vieja, no en la nueva',
    old: '      const porIpNueva = await topePorIp(global.inicio)',
    new: '      const porIpNueva = await topePorIp(miraGlobal.inicio)',
  },
  {
    id: 'ip-retry-sin-suelo-1s',
    file: 'app/api/contact/route.js',
    desc: 'el Retry-After por IP puede salir 0 o negativo cuando la ventana global vence al responder',
    old: 'Math.max(1, Math.ceil((inicio + VENTANA_GLOBAL_MS - Date.now()) / 1000))',
    new: 'Math.ceil((inicio + VENTANA_GLOBAL_MS - Date.now()) / 1000)',
  },
  {
    id: 'ip-retry-recuenta-ventana-vieja',
    file: 'app/api/contact/route.js',
    desc: 'el 429 de la recuenta acota su Retry-After al fin de la ventana vieja',
    old: '      if (!porIpNueva.ok) return cortePorIp(porIpNueva, global.inicio)',
    new: '      if (!porIpNueva.ok) return cortePorIp(porIpNueva, miraGlobal.inicio)',
  },
  {
    id: 'ip-clave-sin-inicio',
    file: 'app/api/contact/route.js',
    desc: 'el contador de la IP pierde el anclaje a la ventana global: se renueva a mitad',
    old: 'comprobarLimite(`contacto-global-ip:${inicio}:${ip}`, {',
    new: 'comprobarLimite(`contacto-global-ip:${ip}`, {',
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
    id: 'ventana-no-se-reinicia',
    file: 'lib/rate-limit.js',
    desc: 'la ventana caducada no se reinicia: el contador sigue sumando sobre la vieja',
    old: '    if (ahora - doc.inicio < ventanaMs) return { doc, ahora };',
    new: '    if (true) return { doc, ahora };',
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
    old: '      filter.vencimiento = null\n',
    new: '',
  },
  {
    id: 'script-no-index',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'no crea el indice TTL',
    old: '  await ContactMessage.createIndexes()',
    new: '  // await ContactMessage.createIndexes()',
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
    old: 'const cambio = { id: doc._id }',
    new: 'const cambio = { id: doc.id }',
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
    old: '    if (!confirmado) {',
    new: '    if (!confirmado && false) {',
  },
  {
    id: 'findone-token-only',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el GET busca el token sin exigir confirmado:false',
    old: 'try {\n    await connectDB()\n    const doc = await ContactMessage.findOne({ ...filtroToken(token), ...filtroConfirmable(new Date()) })',
    new: 'try {\n    await connectDB()\n    const doc = await ContactMessage.findOne({ ...filtroToken(token) })',
  },
  {
    id: 'findone-token-only-post',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el POST busca el token sin exigir confirmado:false',
    old: 'const siteUrl = siteUrlDe(request)\n    await connectDB()\n    const doc = await ContactMessage.findOne({ ...filtroToken(token), ...filtroConfirmable(new Date()) })',
    new: 'const siteUrl = siteUrlDe(request)\n    await connectDB()\n    const doc = await ContactMessage.findOne({ ...filtroToken(token) })',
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
  {
    id: 'vida-token-12-dias',
    file: 'lib/token-confirmacion.js',
    desc: 'el enlace vale 12 días en vez de 7',
    old: "export const VIDA_TOKEN_MS = 7 * 24 * 60 * 60 * 1000",
    new: "export const VIDA_TOKEN_MS = 12 * 24 * 60 * 60 * 1000",
  },
  {
    id: 'venc-sin-confirmar-12m',
    file: 'lib/conservacion-mensajes.js',
    desc: 'un mensaje sin confirmar vence a 12 meses, no a 7 días',
    old: "  if (!confirmado) return new Date(creado.getTime() + VIDA_TOKEN_MS)\n",
    new: "",
  },
  {
    id: 'venc-confirmado-7d',
    file: 'lib/conservacion-mensajes.js',
    desc: 'un mensaje confirmado vence a 7 días, no a 12 meses',
    old: "  vence.setUTCMonth(vence.getUTCMonth() + MESES_CONSERVACION)\n  return vence",
    new: "  return new Date(creado.getTime() + VIDA_TOKEN_MS)",
  },
  {
    id: 'entrega-no-marcada',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la entrega terminada no se marca: un reintento reenvía lo ya entregado',
    old: "await ContactMessage.updateOne(suReclamo, { entregadoEn: new Date() })",
    new: "await Promise.resolve(suReclamo)",
  },
  {
    id: 'reversion-sin-duenio',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la reversión por fallo escribe solo por _id: un intento viejo pisa el reclamo nuevo',
    old: 'const suReclamo = { _id: confirmado._id, entregaReclamadaEn: ahora }',
    new: 'const suReclamo = { _id: confirmado._id }',
  },
  {
    id: 'cierre-sin-duenio',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el cierre de la entrega escribe solo por _id',
    old: 'await ContactMessage.updateOne(suReclamo, { entregadoEn: new Date() })',
    new: 'await ContactMessage.updateOne({ _id: confirmado._id }, { entregadoEn: new Date() })',
  },
  {
    id: 'marca-sin-duenio',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la marca de cada correo escribe solo por _id',
    old: 'ContactMessage.updateOne(suReclamo, { [campo]: new Date() })',
    new: 'ContactMessage.updateOne({ _id: confirmado._id }, { [campo]: new Date() })',
  },
  {
    id: 'sin-marca-por-correo',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'no se marca cada correo al salir: el reintento reenvía los dos',
    old: 'await marcar?.(campo);',
    new: '',
  },
  {
    id: 'reenvia-lo-enviado',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'el reintento ignora las marcas y reenvía un correo ya enviado',
    old: 'if (doc[campo]) return true;',
    new: '',
  },
  {
    id: 'sin-idempotencia',
    file: 'lib/resend.js',
    desc: 'sendEmail no pasa la clave de idempotencia al SDK',
    old: 'opciones.idempotencyKey ? { idempotencyKey: opciones.idempotencyKey } : undefined',
    new: 'undefined',
  },
  {
    id: 'clave-no-estable',
    file: 'app/api/contact/confirm/entrega.js',
    desc: 'la clave de idempotencia cambia en cada intento',
    old: 'return `confirmacion-${doc._id}-${destinatario}`;',
    new: 'return `confirmacion-${doc._id}-${destinatario}-${Date.now()}`;',
  },
  {
    id: 'reintento-sin-entregado',
    file: 'lib/token-confirmacion.js',
    desc: 'el reintento ignora entregadoEn: reenvía mensajes ya entregados',
    old: "    entregadoEn: null,\n    entregaReclamadaEn: { $lt:",
    new: "    entregaReclamadaEn: { $lt:",
  },
  {
    id: 'reclamo-sin-plazo',
    file: 'lib/token-confirmacion.js',
    desc: 'el reclamo no caduca: un corte sigue perdiendo el mensaje',
    old: "entregaReclamadaEn: { $lt: new Date(ahora.getTime() - ESPERA_RECLAMO_MS) }",
    new: "entregaReclamadaEn: { $lt: new Date(ahora.getTime() - ESPERA_RECLAMO_MS * 1e6) }",
  },
  {
    id: 'reclamo-vigente-reentregable',
    file: 'lib/token-confirmacion.js',
    desc: 'el reintento casa con reclamos vivos: dos entregas simultáneas',
    old: "entregaReclamadaEn: { $lt: new Date(ahora.getTime() - ESPERA_RECLAMO_MS) }",
    new: "entregaReclamadaEn: { $lt: new Date(ahora.getTime() + ESPERA_RECLAMO_MS) }",
  },
  {
    id: 'filtro-con-token-claro',
    file: 'lib/token-confirmacion.js',
    desc: 'filtroToken vuelve a aceptar el token en claro de filas heredadas',
    old: "return { tokenHash: hashToken(token) }",
    new: "return { $or: [{ tokenHash: hashToken(token) }, { token }] }",
  },
  {
    id: 'filtro-solo-token-claro',
    file: 'lib/token-confirmacion.js',
    desc: 'filtroToken busca solo por el token en claro, sin hash',
    old: "return { tokenHash: hashToken(token) }",
    new: "return { token }",
  },
  {
    id: 'get-limite-11',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope del GET sube a 11',
    old: "const LIMITE_CONFIRMACION_GET_IP = 10",
    new: "const LIMITE_CONFIRMACION_GET_IP = 11",
  },
  {
    id: 'get-cubo-compartido',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el GET comparte el cubo por IP con el POST',
    old: "claveCliente(request, 'confirmacion-previa')",
    new: "claveCliente(request, 'confirmacion')",
  },
  {
    id: 'post-limite-ip-11',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope por IP del POST sube a 11',
    old: "const LIMITE_CONFIRMACION_IP = 10\n",
    new: "const LIMITE_CONFIRMACION_IP = 11\n",
  },
  {
    id: 'post-limite-token-6',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope por token sube a 6',
    old: "const LIMITE_CONFIRMACION_TOKEN = 5",
    new: "const LIMITE_CONFIRMACION_TOKEN = 6",
  },
  {
    id: 'cuerpo-antes-de-cuota',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el POST lee el cuerpo antes de comprobar la cuota por IP',
    old: "export async function POST(request) {\n",
    new: "export async function POST(request) {\n  await request.text().catch(() => {})\n",
  },
  {
    id: 'content-type-prefijo',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el Content-Type se compara por prefijo',
    old: "if (medio !== 'application/x-www-form-urlencoded') {",
    new: "if (!medio.startsWith('application/x-www-form-urlencoded')) {",
  },
  {
    id: 'content-type-con-parametros',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el Content-Type no admite parámetros (charset)',
    old: ".split(';')[0].trim().toLowerCase()",
    new: ".trim().toLowerCase()",
  },
  {
    id: 'bytes-100',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope del cuerpo baja a 100 bytes',
    old: "const LIMITE_BYTES = 1_000",
    new: "const LIMITE_BYTES = 100",
  },
  {
    id: 'bytes-1001',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope del cuerpo sube a 1.001 bytes',
    old: "const LIMITE_BYTES = 1_000",
    new: "const LIMITE_BYTES = 1_001",
  },
  {
    id: 'bytes-999',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el tope del cuerpo baja a 999 bytes',
    old: "const LIMITE_BYTES = 1_000",
    new: "const LIMITE_BYTES = 999",
  },
  {
    id: 'update-sin-edad',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el update atómico no exige la edad del mensaje',
    old: "        createdAt: { $gt: new Date(ahora.getTime() - VIDA_TOKEN_MS) },\n",
    new: "",
  },
  {
    id: 'update-edad-al-reves',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el update atómico exige la edad al revés',
    old: "createdAt: { $gt: new Date(ahora.getTime() - VIDA_TOKEN_MS) }",
    new: "createdAt: { $lt: new Date(ahora.getTime() - VIDA_TOKEN_MS) }",
  },
  {
    id: 'ratelimit-map',
    file: 'lib/rate-limit.js',
    desc: 'el contador vive en un Map del módulo, no en la colección ratelimits',
    old: "async function coleccionLimites() {\n  const conexion = await connectDB();\n  return conexion.connection.db.collection(COLECCION);\n}",
    new: "const memoria = new Map();\nasync function coleccionLimites() {\n  await connectDB();\n  return {\n    createIndex: async () => 'indice',\n    findOneAndUpdate: async (filtro, cambio, opciones = {}) => {\n      let doc = memoria.get(filtro._id);\n      if (!doc || (filtro.inicio !== undefined && doc.inicio !== filtro.inicio)) {\n        if (!doc && !opciones.upsert) return null;\n        if (doc) return null;\n        doc = { _id: filtro._id, ...(cambio.$setOnInsert || {}) };\n        memoria.set(doc._id, doc);\n      }\n      for (const [k, v] of Object.entries(cambio.$inc || {})) doc[k] = (doc[k] || 0) + v;\n      Object.assign(doc, cambio.$set || {});\n      return { ...doc };\n    },\n  };\n}",
  },
  {
    id: 'ratelimit-sin-ttl',
    file: 'lib/rate-limit.js',
    desc: 'la colección ratelimits no tiene índice TTL',
    old: "      .createIndex({ expiraEn: 1 }, { expireAfterSeconds: 0 })",
    new: "      .createIndex({ expiraEn: 1 })",
  },
  {
    id: 'ratelimit-indice-abierto',
    file: 'lib/rate-limit.js',
    desc: 'si el índice TTL no se crea, se cuenta igualmente (sin caducidad)',
    old: 'if (!indiceListo) {',
    new: 'if (false) {',
  },
  {
    id: 'volcado-temporal-viejo',
    file: 'tools/migrar-cuaderno.mjs',
    desc: 'un temporal que dejó una ejecución interrumpida hace fallar el volcado',
    old: '  rmSync(temporal, { force: true })\n  try {',
    new: '  try {',
  },
  {
    id: 'volcado-temporal-abierto',
    file: 'tools/migrar-cuaderno.mjs',
    desc: 'el temporal del volcado se crea con 0644 en vez de 0600',
    old: "{ mode: 0o600, flag: 'wx' }",
    new: "{ mode: 0o644, flag: 'wx' }",
  },
  {
    id: 'volcado-sin-renombrar',
    file: 'tools/migrar-cuaderno.mjs',
    desc: 'el volcado no renombra el temporal sobre el destino',
    old: '    renameSync(temporal, archivo)\n',
    new: '',
  },
  {
    id: 'script-indice-siempre',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: '--aplicar llama a createIndexes aunque el TTL ya exista',
    old: '  if (ttl) {\n    log(`Índice TTL ya existente',
    new: '  if (false) {\n    log(`Índice TTL ya existente',
  },
  {
    id: 'script-indice-mudo',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'se crea el índice TTL sin avisar en la salida',
    old: '    log(\n      `Se va a crear el índice TTL',
    new: '    String(\n      `Se va a crear el índice TTL',
  },
  {
    id: 'plan-recalculado-modificados',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'un modifiedCount que no cuadra con el plan no se trata como error',
    old: 'if (modificados !== plan.length) {',
    new: 'if (false) {',
  },
  {
    id: 'plan-sin-relectura',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'no se comprueba que los _id del plan sigan cumpliendo antes de escribir',
    old: 'if (movidos > 0) {',
    new: 'if (false) {',
  },
  {
    id: 'cf-parcial',
    file: 'lib/validation.js',
    desc: 'limpiarTexto solo quita unos pocos invisibles, no toda la categoría Cf',
    old: "replace(/\\p{Cf}/gu, '')",
    new: "replace(/[\\u200B-\\u200D\\uFEFF]/gu, '')",
  },
  {
    id: 'cf-quita-controles',
    file: 'lib/validation.js',
    desc: 'limpiarTexto quita también los saltos de línea (Cc)',
    old: "replace(/\\p{Cf}/gu, '')",
    new: "replace(/[\\p{Cf}\\n]/gu, '')",
  },
  {
    id: 'alias-mas',
    file: 'lib/rate-limit.js',
    desc: 'el alias +algo no se quita',
    old: "  if (mas >= 0) local = local.slice(0, mas);\n",
    new: "",
  },
  {
    id: 'alias-puntos-gmail',
    file: 'lib/rate-limit.js',
    desc: 'los puntos de Gmail no se quitan',
    old: "  if (DOMINIOS_GMAIL.has(dominio)) local = local.replaceAll('.', '');\n",
    new: "",
  },
  {
    id: 'alias-puntos-todos',
    file: 'lib/rate-limit.js',
    desc: 'los puntos se quitan en cualquier dominio',
    old: "  if (DOMINIOS_GMAIL.has(dominio)) local",
    new: "  if (true) local",
  },
  {
    id: 'alias-googlemail',
    file: 'lib/rate-limit.js',
    desc: 'googlemail.com no cuenta como Gmail',
    old: "new Set(['gmail.com', 'googlemail.com'])",
    new: "new Set(['gmail.com'])",
  },
  {
    id: 'alias-minusculas',
    file: 'lib/rate-limit.js',
    desc: 'la dirección de destino no se pasa a minúsculas',
    old: "String(email || '').trim().toLowerCase()",
    new: "String(email || '').trim()",
  },
  {
    id: 'mailto-sin-escape',
    file: 'lib/emails.js',
    desc: 'el mailto no escapa el correo para URI',
    old: "`mailto:${encodeURIComponent(email).replace(/%40/g, '@')}`",
    new: "`mailto:${email}`",
  },
  {
    id: 'mailto-sin-escape-html',
    file: 'lib/emails.js',
    desc: 'el href del enlace del correo no escapa el HTML',
    old: "href=\"${escapeHtml(mailtoHref(email))}\"",
    new: "href=\"${mailtoHref(email)}\"",
  },
  {
    id: 'regex-mailto-abierta',
    file: 'lib/validation.js',
    desc: 'la validación de correo admite ? & = en la dirección',
    old: "[^\\s@?&=%#,;:/\\\\]+@",
    new: "[^\\s@]+@",
  },
  {
    id: 'script-sin-autocreate',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la conexión del script deja autoCreate activo',
    old: "  autoCreate: false,\n",
    new: "",
  },
  {
    id: 'script-sin-autoindex',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la conexión del script deja autoIndex activo',
    old: "  autoIndex: false,\n",
    new: "",
  },
  {
    id: 'script-sin-exigir-simulacion',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: '--aplicar no exige simulación previa',
    old: "if (!simulacionPrevia || simulacionPrevia.simulacion !== true) {",
    new: "if (false) {",
  },
  {
    id: 'script-ignora-vencidos',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: '--aplicar escribe aunque haya mensajes ya vencidos',
    old: "  if (vencidos > 0) {",
    new: "  if (vencidos > 0 && false) {",
  },
  {
    id: 'script-vencidos-estricto',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'un vencimiento igual a ahora no cuenta como vencido',
    old: "c.vencimiento.getTime() <= ahora.getTime()",
    new: "c.vencimiento.getTime() < ahora.getTime()",
  },
  {
    id: 'script-consulta-sin-token',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la consulta del script ignora el token en claro',
    old: "        { token: { $exists: true, $ne: null } },\n",
    new: "",
  },
  {
    id: 'script-consulta-sin-confirmar',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la consulta del script ignora los sin confirmar',
    old: "        { confirmado: false },\n",
    new: "",
  },
  {
    id: 'script-consulta-sin-vencimiento',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'la consulta del script ignora los sin vencimiento',
    old: "        { vencimiento: null },\n",
    new: "",
  },
  {
    id: 'script-no-limpia-claro',
    file: 'scripts/conservacion-mensajes.mjs',
    desc: 'las filas con hash correcto no se limpian',
    old: "        } else if (limpiarToken) {",
    new: "        } else if (limpiarToken && false) {",
  },
  {
    id: 'plan-no-limpia-claro',
    file: 'lib/conservacion-mensajes.js',
    desc: 'el plan omite las filas con tokenHash y token a la vez',
    old: "        cambio.limpiarToken = true",
    new: "        // omitido",
  },
  {
    id: 'plan-hash-ajeno-ok',
    file: 'lib/conservacion-mensajes.js',
    desc: 'el plan no reescribe un tokenHash que no corresponde al token',
    old: "if (doc.tokenHash !== hash) {",
    new: "if (!doc.tokenHash) {",
  },
  {
    id: 'log-limite-con-mensaje',
    file: 'lib/rate-limit.js',
    desc: 'el fallo del contador vuelve a copiar el mensaje del error al log',
    old: "  } catch {\n    // Aviso fijo: el error puede arrastrar la clave, que lleva IP o correo.\n    console.error('Rate limit error');",
    new: "  } catch (err) {\n    console.error('Rate limit error', err.message);",
  },
  {
    id: 'correo-no-textual',
    file: 'app/api/contact/route.js',
    desc: 'un correo que no es texto revienta con 500 en vez de dar 400',
    old: "email: typeof email === 'string' ? limpiarTexto(email).trim() : email,",
    new: "email: limpiarTexto(email).trim(),",
  },
  {
    id: 'formulario-activo-sin-montar',
    file: 'components/ContactForm.jsx',
    desc: 'el formulario se puede enviar antes de montar: un envío nativo sin su manejador',
    old: 'disabled={!listo}',
    new: 'disabled={false}',
  },
  {
    id: 'ok-sin-cierre',
    file: 'app/api/contact/confirm/route.js',
    desc: 'dice «ok» aunque el cierre de la entrega no coincida con ningún reclamo',
    old: 'if (cierre?.matchedCount === 0)',
    new: 'if (false)',
  },
  {
    id: 'en-curso-en-el-limite',
    file: 'app/api/contact/confirm/route.js',
    desc: 'a los 5 minutos exactos el reclamo ya no se da por vivo',
    old: 'reclamo >= ahora.getTime() - ESPERA_RECLAMO_MS',
    new: 'reclamo > ahora.getTime() - ESPERA_RECLAMO_MS',
  },
  {
    id: 'codigo-en-la-url',
    file: 'app/api/contact/confirm/route.js',
    desc: 'la pantalla pendiente vuelve a llevar el código en la dirección',
    old: 'const respuesta = pagina(request, `pendiente&vista=${vista}`)',
    new: 'const respuesta = pagina(request, `pendiente&vista=${vista}&token=${token}`)',
  },
  {
    id: 'intento-sin-comprobar',
    file: 'app/api/contact/confirm/route.js',
    desc: 'el POST confirma con la cookie aunque el formulario no traiga su identificador',
    old: "if (confirmacion && new URLSearchParams(bruto).get('intento') === confirmacion.intento) {",
    new: 'if (confirmacion) {',
  },
  {
    id: 'vista-sin-comparar',
    file: 'app/confirmacion/page.js',
    desc: 'la pantalla pendiente ofrece el botón con la cookie de cualquier otro enlace',
    old: 'const confirmacion = cookie && cookie.vista === vista ? cookie : null',
    new: 'const confirmacion = cookie',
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
