import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { connectDB } from '@/lib/mongodb'
import ContactMessage from '@/lib/models/ContactMessage'
import { sendEmail } from '@/lib/resend'
import { contactVerifyEmail } from '@/lib/emails'
import { validateContact, limpiarTexto } from '@/lib/validation'
import { EXPERIMENT_SLUGS, getExperiment } from '@/lib/experiments'
import { claveCliente, claveDestino, comprobarLimite, ipDe, LIMITE_GLOBAL, LIMITE_GLOBAL_POR_IP, LIMITE_POR_DESTINO, VENTANA_DESTINO_MS, VENTANA_GLOBAL_MS } from '@/lib/rate-limit'
import { vencimientoMensaje } from '@/lib/conservacion-mensajes'
import { siteUrlDe } from '@/lib/site-url'
import { hashToken } from '@/lib/token-confirmacion'
import { leerCuerpoLimitado, CuerpoDemasiadoGrande } from './cuerpo'

const LIMITE_BYTES = 10_000

export async function POST(request) {
  const limite = await comprobarLimite(claveCliente(request, 'contacto'))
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

    // Se normaliza antes de validar y de guardar: fuera los invisibles (U+200B y
    // compañía) y, en el correo, los espacios de los extremos. Así lo que se comprueba
    // es exactamente lo que se guarda y la dirección a la que se envía.
    const limpio = {
      name: limpiarTexto(name),
      email: typeof email === 'string' ? limpiarTexto(email).trim() : email,
      message: limpiarTexto(message),
      kind,
      about,
    }

    const validation = validateContact(limpio, EXPERIMENT_SLUGS)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }

    // El correo de verificación sale a la dirección que nombre el cuerpo. Además del
    // límite por IP, se limita cada destinatario y el total de la instancia para que
    // nadie use el sitio como altavoz contra direcciones ajenas.
    const destino = await comprobarLimite(claveDestino(limpio.email), {
      limite: LIMITE_POR_DESTINO,
      ventanaMs: VENTANA_DESTINO_MS,
    })
    if (!destino.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(destino.reintentarEn) } },
      )
    }

    // Tope de la IP sobre el cupo global, anclado a la ventana del propio cubo global: la
    // clave lleva el `inicio` de esa ventana, así el contador de la IP nace y muere con ella y
    // no puede renovarse a mitad. Primero se mira el global sin gastarlo (incremento 0): si
    // está agotado se corta; si no, se conoce su `inicio`. Sin IP fiable no hay tope por IP
    // (agruparía a todos los anónimos en un solo contador): queda solo el cupo global.
    const miraGlobal = await comprobarLimite('contacto:global', {
      limite: LIMITE_GLOBAL,
      ventanaMs: VENTANA_GLOBAL_MS,
      incremento: 0,
    })
    if (!miraGlobal.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(miraGlobal.reintentarEn) } },
      )
    }

    const ip = ipDe(request)
    // Retry-After de un 429 por IP: nunca más allá del fin de la ventana global de la que cuelga.
    const hastaFinGlobal = (inicio) => Math.max(1, Math.ceil((inicio + VENTANA_GLOBAL_MS - Date.now()) / 1000))
    const cortePorIp = (porIp, inicio) => NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(Math.min(porIp.reintentarEn, hastaFinGlobal(inicio))) } },
    )
    const topePorIp = (inicio) => comprobarLimite(`contacto-global-ip:${inicio}:${ip}`, {
      limite: LIMITE_GLOBAL_POR_IP,
      ventanaMs: VENTANA_GLOBAL_MS,
    })

    if (ip) {
      const porIp = await topePorIp(miraGlobal.inicio)
      if (!porIp.ok) return cortePorIp(porIp, miraGlobal.inicio)
    }

    const global = await comprobarLimite('contacto:global', {
      limite: LIMITE_GLOBAL,
      ventanaMs: VENTANA_GLOBAL_MS,
    })
    if (!global.ok) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(global.reintentarEn) } },
      )
    }

    // La ventana global pudo renovarse entre la mirada y el cargo: el tope por IP de arriba se
    // contó en la ventana vieja. Se cuenta también en la nueva y, si ya está lleno, se corta.
    // La unidad global ya cargada se queda gastada: no se devuelve (devolverla sería otra
    // escritura no atómica) y el error va del lado seguro, el techo global nunca se supera.
    if (ip && global.inicio !== miraGlobal.inicio) {
      const porIpNueva = await topePorIp(global.inicio)
      if (!porIpNueva.ok) return cortePorIp(porIpNueva, global.inicio)
    }

    // Se resuelve antes de escribir: en producción, si falta NEXT_PUBLIC_SITE_URL, la
    // petición falla aquí y no deja una fila que nunca se podría confirmar.
    const siteUrl = siteUrlDe(request)

    const token = randomUUID()
    const createdAt = new Date()

    await connectDB()
    const mensaje = await ContactMessage.create({
      name: limpio.name,
      email: limpio.email,
      message: limpio.message,
      kind,
      about,
      tokenHash: hashToken(token),
      createdAt,
      // Sin confirmar: vence con el enlace (7 días). Al confirmar pasa a 12 meses.
      vencimiento: vencimientoMensaje(createdAt, false),
    })

    const envio = await sendEmail({
      to: limpio.email,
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
    // Solo el nombre del error: el mensaje de Mongo o de Resend puede llevar datos de
    // la persona que escribió.
    console.error('Contact error:', err.name)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
