// Origen público del sitio, en un solo sitio. En producción no se admite el Host de la
// petición: un enlace con el token que saliera de ahí podría apuntar a un dominio ajeno.
// Fuera de producción (desarrollo y pruebas) se usa el origen de la propia petición.
export function siteUrlDe(request) {
  const configurada = (process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (configurada) return configurada.replace(/\/$/, '')

  if (process.env.VERCEL_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_SITE_URL no está configurada en producción')
  }

  return new URL(request.url).origin.replace(/\/$/, '')
}
