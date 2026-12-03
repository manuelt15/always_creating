/** @type {import('next').NextConfig} */
const cabecerasSeguridad = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

// Next mete scripts y estilos en línea (el arranque del tema, la carga de React), así que
// sin nonces por middleware la CSP necesita 'unsafe-inline'. Aun así cierra los orígenes
// externos, el marco y los objetos. En desarrollo se omite porque el HMR usa eval.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

const nextConfig = {
  async headers() {
    const cabeceras = [...cabecerasSeguridad]
    if (process.env.NODE_ENV === 'production') {
      cabeceras.push({ key: 'Content-Security-Policy', value: csp })
    }
    return [{ source: '/(.*)', headers: cabeceras }]
  },
}

export default nextConfig
