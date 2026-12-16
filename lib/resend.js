import { Resend } from 'resend'

export const resend = new Resend(process.env.RESEND_API_KEY)

// Remitente: tiene que ser una dirección del dominio verificado en Resend (alwayscreating.es).
// onboarding@resend.dev es el remitente de pruebas de Resend y solo entrega al correo dueño de
// la cuenta: con él, quien escribe nunca recibe el enlace de confirmación.
export const FROM_EMAIL  = process.env.FROM_EMAIL  || 'onboarding@resend.dev'
export const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'contact.manueltorres@gmail.com'

// El SDK no lanza cuando Resend rechaza un envío: devuelve { error }. Aquí se comprueba y se
// registra, para que un fallo de correo no pase en silencio.
// `opciones.idempotencyKey` (opcional) va al SDK como cabecera Idempotency-Key: Resend no repite
// un envío con la misma clave dentro de su ventana.
export async function sendEmail(params, opciones = {}) {
  try {
    const { data, error } = await resend.emails.send(
      { from: FROM_EMAIL, ...params },
      opciones.idempotencyKey ? { idempotencyKey: opciones.idempotencyKey } : undefined,
    )
    if (error) {
      console.error('Resend rechazó un envío:', error.name)
      return { ok: false, error }
    }
    return { ok: true, id: data?.id }
  } catch (err) {
    console.error('Fallo al enviar un correo:', err.name)
    return { ok: false, error: err }
  }
}
