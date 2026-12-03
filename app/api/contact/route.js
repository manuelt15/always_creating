import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { connectDB } from '@/lib/mongodb'
import ContactMessage from '@/lib/models/ContactMessage'
import { sendEmail } from '@/lib/resend'
import { contactVerifyEmail } from '@/lib/emails'
import { validateContact } from '@/lib/validation'
import { EXPERIMENT_SLUGS, getExperiment } from '@/lib/experiments'
import { claveCliente, claveDestino, comprobarLimite, LIMITE_GLOBAL, LIMITE_POR_DESTINO, VENTANA_DESTINO_MS, VENTANA_GLOBAL_MS } from '@/lib/rate-limit'
import { vencimientoMensaje } from '@/lib/conservacion-mensajes'
import { leerCuerpoLimitado, CuerpoDemasiadoGrande } from './cuerpo'

const LIMITE_BYTES = 10_000

export async function POST(request) {
  const limite = comprobarLimite(claveCliente(request, 'contacto'))
  if (!limite.ok) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(limite.reintentarEn) } },
    )
  }

  try {
    let bruto
    try {
      bruto = await leerCuerpoLimitado(request, LIMITE_BYTES)
    } catch (err) {
      if (err instanceof CuerpoDemasiadoGrande) {
        return NextResponse.json({ error: 'Message too long' }, { status: 413 })
      }
      throw err
    }

    let body
    try {
      body = JSON.parse(bruto)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const { name, email, message, kind = 'idea' } = body || {}
    const about = body?.about || null

    const validation = validateContact(body, EXPERIMENT_SLUGS)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }

    // El correo de verificación sale a la dirección que nombre el cuerpo. Además del
    // límite por IP, se limita cada destinatario y el total de la instancia para que
    // nadie use el sitio como altavoz contra direcciones ajenas.
    const destino = comprobarLimite(claveDestino(email), {
      limite: LIMITE_POR_DESTINO,
      ventanaMs: VENTANA_DESTINO_MS,
    })
    if (!destino.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(destino.reintentarEn) } },
      )
    }

    const global = comprobarLimite('contacto:global', {
      limite: LIMITE_GLOBAL,
      ventanaMs: VENTANA_GLOBAL_MS,
    })
    if (!global.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(global.reintentarEn) } },
      )
    }

    const token = randomUUID()
    const createdAt = new Date()

    await connectDB()
    const mensaje = await ContactMessage.create({
      name,
      email,
      message,
      kind,
      about,
      token,
      createdAt,
      vencimiento: vencimientoMensaje(createdAt),
    })

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/$/, '')
    const envio = await sendEmail({
      to: email,
      subject: 'Confirma tu mensaje, always creating',
      html: contactVerifyEmail({
        url: `${siteUrl}/api/contact/confirm?token=${token}`,
        kind,
        about: getExperiment(about)?.title || null,
        siteUrl,
      }),
    })

    // Sin el correo no hay enlace y el mensaje nunca se confirma: se borra la fila y se
    // dice la verdad, en vez de dejar un pendiente huérfano y responder 201.
    if (!envio.ok) {
      await ContactMessage.deleteOne({ _id: mensaje._id })
      return NextResponse.json({ error: 'Confirmation email could not be sent' }, { status: 502 })
    }

    // Nada se entrega hasta que el remitente confirme desde su propio correo.
    return NextResponse.json({ success: true, pending: true }, { status: 201 })
  } catch (err) {
    console.error('Contact error:', err.message)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
