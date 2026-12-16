/** @type {import('next').NextConfig} */
const cabecerasSeguridad = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

// Next mete scripts y estilos en línea (el arranque del tema, la carga de React), así que
// sin nonces por middleware la CSP necesita 'unsafe-inline'. Aun así cierra los orígenes
// externos, el marco y los objetos. En desarrollo se omite porque el HMR usa eval.
const cspBase = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
]

// Quién puede incrustar la página. Por defecto nadie; solo /prototipos/** admite el marco
// del propio sitio (la página del experimento los muestra en un iframe same-origin).
// Next aplica todas las reglas que casan y, con la misma clave, gana la última, así que
// las dos reglas de marco no se solapan: la general excluye /prototipos.
const marco = (xFrameOptions, frameAncestors) => {
  const cabeceras = [{ key: 'X-Frame-Options', value: xFrameOptions }]
  if (process.env.NODE_ENV === 'production') {
    const csp = [...cspBase, `frame-ancestors ${frameAncestors}`].join('; ')
    cabeceras.push({ key: 'Content-Security-Policy', value: csp })
  }
  return cabeceras
}

const nextConfig = {
  async headers() {
    return [
      { source: '/(.*)', headers: cabecerasSeguridad },
      { source: '/((?!prototipos(?:/|$)).*)', headers: marco('DENY', "'none'") },
      { source: '/prototipos/:path*', headers: marco('SAMEORIGIN', "'self'") },
    ]
  },
}

export default nextConfig
