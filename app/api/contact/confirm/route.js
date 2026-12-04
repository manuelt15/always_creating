import { NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongodb'
import ContactMessage from '@/lib/models/ContactMessage'
import { sendEmail, NOTIFY_EMAIL } from '@/lib/resend'
import { tokenVigente, TOKEN_REGEX } from '@/lib/token-confirmacion'
import { entregarConfirmacion } from './entrega'

// El resultado se enseña en una página del sitio (app/confirmacion/page.js), con su estilo y tema.
function pagina(request, estado) {
  return NextResponse.redirect(new URL(`/confirmacion?estado=${estado}`, request.url), 303)
}

// El GET solo comprueba el enlace y ofrece el botón: no escribe nada. Así un escáner de
// correo que precargue el enlace no confirma en nombre de quien escribió.
export async function GET(request) {
  const token = new URL(request.url).searchParams.get('token')
  // El token es un randomUUID: lo que no tenga esa forma no llega a la base de datos.
  if (!token || !TOKEN_REGEX.test(token)) {
    return pagina(request, 'invalido')
  }

  try {
    await connectDB()
    const doc = await ContactMessage.findOne({ token, confirmado: false })

    if (!doc) {
      return pagina(request, 'usado')
    }

    // El enlace vale 7 días desde que llegó el mensaje. Pasado ese plazo no se confirma.
    if (!tokenVigente(doc.createdAt, new Date())) {
      return pagina(request, 'invalido')
    }

    return NextResponse.redirect(
      new URL(`/confirmacion?estado=pendiente&token=${token}`, request.url),
      303,
    )
  } catch (err) {
    console.error('Confirm link error:', err.message)
    return pagina(request, 'error')
  }
}

// El POST confirma: la acción la dispara la persona al pulsar el botón del formulario.
export async function POST(request) {
  let token
  try {
    token = (await request.formData()).get('token')
  } catch {
    return pagina(request, 'invalido')
  }

  // El token es un randomUUID: lo que no tenga esa forma no llega a la base de datos.
  if (!token || !TOKEN_REGEX.test(token)) {
    return pagina(request, 'invalido')
  }

  try {
    await connectDB()
    const doc = await ContactMessage.findOne({ token, confirmado: false })

    if (!doc) {
      return pagina(request, 'usado')
    }

    // El enlace vale 7 días desde que llegó el mensaje. Pasado ese plazo no se confirma.
    if (!tokenVigente(doc.createdAt, new Date())) {
      return pagina(request, 'invalido')
    }

    // confirmado:false en el update evita confirmar dos veces si llegan dos peticiones a la vez.
    const confirmado = await ContactMessage.findOneAndUpdate(
      { _id: doc._id, confirmado: false },
      { confirmado: true, confirmadoEn: new Date() },
      { new: true },
    )

    if (!confirmado) {
      return pagina(request, 'usado')
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/$/, '')
    const entregado = await entregarConfirmacion({
      doc: confirmado,
      siteUrl,
      destinatarioAviso: NOTIFY_EMAIL,
      enviar: sendEmail,
    })

    // Si algún correo falló, el token vuelve a quedar abierto para reintentar el enlace.
    // Se prefiere un posible correo repetido a un mensaje que se da por entregado sin serlo.
    if (!entregado) {
      await ContactMessage.updateOne(
        { _id: confirmado._id },
        { confirmado: false, confirmadoEn: null },
      )
      return pagina(request, 'error')
    }

    return pagina(request, 'ok')
  } catch (err) {
    console.error('Confirm error:', err.message)
    return pagina(request, 'error')
  }
}
