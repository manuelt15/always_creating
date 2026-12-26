import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { connectDB } from '@/lib/mongodb'
import ContactMessage from '@/lib/models/ContactMessage'
import { sendEmail, NOTIFY_EMAIL } from '@/lib/resend'
import {
  tokenVigente,
  TOKEN_REGEX,
  VIDA_TOKEN_MS,
  hashToken,
  filtroToken,
  filtroConfirmable,
  ESPERA_RECLAMO_MS,
} from '@/lib/token-confirmacion'
import { vencimientoMensaje } from '@/lib/conservacion-mensajes'
import { claveCliente, comprobarLimite, VENTANA_DESTINO_MS } from '@/lib/rate-limit'
import { siteUrlDe } from '@/lib/site-url'
import {
  COOKIE_CONFIRMACION,
  VIDA_COOKIE_S,
  opcionesCookie,
  leerConfirmacion,
} from '@/lib/confirmacion-navegador'
import { leerCuerpoLimitado, CuerpoDemasiadoGrande } from '../cuerpo'
import { entregarConfirmacion } from './entrega'

// Un humano confirma una vez; estos topes solo frenan el abuso automatizado. El de la IP
// protege la instancia y el del token evita machacar el mismo enlace sin bloquear a
// quien comparte IP (una oficina, una red móvil).
const LIMITE_CONFIRMACION_IP = 10
// El GET (previsualizar el enlace) tiene su propio cubo por IP, con el mismo tope: un
// escáner o un vistazo al enlace no gasta el clic de confirmación del POST.
const LIMITE_CONFIRMACION_GET_IP = 10
const LIMITE_CONFIRMACION_TOKEN = 5
// El formulario manda solo `intento=<uuid>`: unos 44 bytes. El tope deja margen y no más.
const LIMITE_BYTES = 1_000

// El resultado se enseña en una página del sitio (app/confirmacion/page.js), con su estilo y tema.
// Ninguna de estas redirecciones se guarda ni manda la dirección de origen como referencia.
function pagina(request, estado) {
  const respuesta = NextResponse.redirect(new URL(`/confirmacion?estado=${estado}`, request.url), 303)
  respuesta.headers.set('Referrer-Policy', 'no-referrer')
  respuesta.headers.set('Cache-Control', 'no-store')
  return respuesta
}

// Cuando no hay nada que reclamar, o se ha perdido el reclamo, el resultado sale del estado
// actual del mensaje y no de lo que se leyó antes.
async function estadoDelEnlace(token) {
  const doc = await ContactMessage.findOne(filtroToken(token))
  if (!doc || doc.entregadoEn) return 'usado'
  // Confirmado sin reclamo: anterior a las marcas de entrega, se da por entregado.
  if (doc.confirmado === true && !doc.entregaReclamadaEn) return 'usado'
  const ahora = new Date()
  if (!tokenVigente(doc.createdAt, ahora)) return 'invalido'
  const reclamo = new Date(doc.entregaReclamadaEn ?? NaN).getTime()
  if (doc.confirmado === true && reclamo >= ahora.getTime() - ESPERA_RECLAMO_MS) return 'en-curso'
  // Vigente y libre otra vez: se invita a reabrir el enlace, sin reclamar en esta petición.
  return 'error'
}

// El GET solo comprueba el enlace y ofrece el botón: no escribe nada. Así un escáner de
// correo que precargue el enlace no confirma en nombre de quien escribió.
export async function GET(request) {
  const token = new URL(request.url).searchParams.get('token')
  // El token es un randomUUID: lo que no tenga esa forma no llega a la base de datos.
  if (!token || !TOKEN_REGEX.test(token)) {
    return pagina(request, 'invalido')
  }

  // El tope por IP va antes de tocar Mongo, igual que en el POST.
  const porIp = await comprobarLimite(claveCliente(request, 'confirmacion-previa'), {
    limite: LIMITE_CONFIRMACION_GET_IP,
  })
  if (!porIp.ok) {
    return pagina(request, 'limite')
  }

  try {
    await connectDB()
    const doc = await ContactMessage.findOne({ ...filtroToken(token), ...filtroConfirmable(new Date()) })

    if (!doc) {
      return pagina(request, await estadoDelEnlace(token))
    }

    // El enlace vale 7 días desde que llegó el mensaje. Pasado ese plazo no se confirma.
    if (!tokenVigente(doc.createdAt, new Date())) {
      return pagina(request, 'invalido')
    }

    // La cookie no sobrevive al enlace: dura 10 minutos o lo que le quede.
    const restante = Math.floor((new Date(doc.createdAt).getTime() + VIDA_TOKEN_MS - Date.now()) / 1000)
    const maxAge = Math.min(VIDA_COOKIE_S, restante)
    if (maxAge < 1) return pagina(request, 'invalido')

    // La vista ata la pantalla a este enlace: si luego se abre otro, la anterior no ofrece el botón.
    const vista = randomUUID()
    const respuesta = pagina(request, `pendiente&vista=${vista}`)
    respuesta.cookies.set(COOKIE_CONFIRMACION, `${token}.${randomUUID()}.${vista}`, {
      ...opcionesCookie(request),
      maxAge,
    })
    return respuesta
  } catch {
    console.error('Confirm link error')
    return pagina(request, 'error')
  }
}

// El POST confirma: la acción la dispara la persona al pulsar el botón del formulario.
export async function POST(request) {
  // El tope por IP va antes de leer el cuerpo: una petición cortada no consume memoria
  // ni toca Mongo. El de token necesita el valor, así que va después.
  const porIp = await comprobarLimite(claveCliente(request, 'confirmacion'), {
    limite: LIMITE_CONFIRMACION_IP,
  })
  if (!porIp.ok) {
    return pagina(request, 'limite')
  }

  let token
  try {
    // Tipo de medio exacto; los parámetros (charset) se admiten, un sufijo no.
    const medio = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (medio !== 'application/x-www-form-urlencoded') {
      return pagina(request, 'invalido')
    }
    const bruto = await leerCuerpoLimitado(request, LIMITE_BYTES)
    // El código sale solo de la cookie, y solo si el formulario trae su identificador.
    const confirmacion = leerConfirmacion(request.cookies)
    if (confirmacion && new URLSearchParams(bruto).get('intento') === confirmacion.intento) {
      token = confirmacion.token
    }
  } catch (err) {
    if (err instanceof CuerpoDemasiadoGrande) return pagina(request, 'error')
    return pagina(request, 'invalido')
  }

  if (!token) {
    return pagina(request, 'invalido')
  }

  const porToken = await comprobarLimite(`confirmacion-token:${token}`, {
    limite: LIMITE_CONFIRMACION_TOKEN,
    ventanaMs: VENTANA_DESTINO_MS,
  })
  if (!porToken.ok) {
    return pagina(request, 'limite')
  }

  try {
    // En producción, si falta NEXT_PUBLIC_SITE_URL, se falla antes de confirmar.
    const siteUrl = siteUrlDe(request)
    await connectDB()
    const doc = await ContactMessage.findOne({ ...filtroToken(token), ...filtroConfirmable(new Date()) })

    if (!doc) {
      return pagina(request, await estadoDelEnlace(token))
    }

    // El enlace vale 7 días desde que llegó el mensaje. Pasado ese plazo no se confirma.
    if (!tokenVigente(doc.createdAt, new Date())) {
      return pagina(request, 'invalido')
    }

    // El update es el reclamo de la entrega: solo una petición lo gana, aunque lleguen dos a la
    // vez. Gana sobre un mensaje sin confirmar o sobre uno confirmado cuya entrega quedó a medias
    // (reclamo caducado). Al ganarlo, el mensaje pasa de 7 días a 12 meses de conservación.
    // entregadoEn solo se escribe cuando la entrega termina bien (más abajo).
    const ahora = new Date()
    const confirmado = await ContactMessage.findOneAndUpdate(
      // La edad también va en el filtro: si el enlace caduca entre la lectura y el update, no
      // se confirma (la comprobación de arriba y esta no son atómicas juntas).
      {
        _id: doc._id,
        ...filtroConfirmable(ahora),
        createdAt: { $gt: new Date(ahora.getTime() - VIDA_TOKEN_MS) },
      },
      {
        confirmado: true,
        confirmadoEn: ahora,
        entregaReclamadaEn: ahora,
        entregadoEn: null,
        vencimiento: vencimientoMensaje(doc.createdAt, true),
        tokenHash: hashToken(token),
        token: null,
      },
      { new: true },
    )

    if (!confirmado) {
      return pagina(request, await estadoDelEnlace(token))
    }

    // Solo el dueño del reclamo vigente escribe: todo lo que viene después se filtra por el valor
    // exacto de entregaReclamadaEn que escribió este intento. Si otro lo reclamó mientras tanto
    // (el reclamo caducó), estas escrituras no casan con nada y no pisan su estado.
    const suReclamo = { _id: confirmado._id, entregaReclamadaEn: ahora }

    const entregado = await entregarConfirmacion({
      doc: confirmado,
      siteUrl,
      destinatarioAviso: NOTIFY_EMAIL,
      enviar: sendEmail,
      marcar: (campo) => ContactMessage.updateOne(suReclamo, { [campo]: new Date() }),
    })

    // Si algún correo falló, el token vuelve a quedar abierto para reintentar el enlace.
    // Se prefiere un posible correo repetido a un mensaje que se da por entregado sin serlo.
    if (!entregado) {
      const revertido = await ContactMessage.updateOne(
        suReclamo,
        {
          confirmado: false,
          confirmadoEn: null,
          entregaReclamadaEn: null,
          // Vuelve a ser un mensaje sin confirmar: otra vez 7 días, no 12 meses.
          vencimiento: vencimientoMensaje(confirmado.createdAt, false),
        },
      )
      // Sin coincidencia: otro intento tiene ya el reclamo y es quien decide el resultado.
      if (revertido?.matchedCount === 0) return pagina(request, await estadoDelEnlace(token))
      return pagina(request, 'error')
    }

    // Solo ahora la entrega cuenta como hecha: si la función se corta antes de llegar aquí, el
    // mensaje queda confirmado sin entregar y el enlace puede reclamarlo pasado el plazo.
    const cierre = await ContactMessage.updateOne(suReclamo, { entregadoEn: new Date() })
    if (cierre?.matchedCount === 0) return pagina(request, await estadoDelEnlace(token))

    const hecho = pagina(request, 'ok')
    hecho.cookies.set(COOKIE_CONFIRMACION, '', { ...opcionesCookie(request), maxAge: 0 })
    return hecho
  } catch (err) {
    // Solo el nombre: el mensaje crudo de Mongo puede llevar el correo o el texto.
    console.error('Confirm error:', err.name)
    return pagina(request, 'error')
  }
}
