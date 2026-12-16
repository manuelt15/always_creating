import { NextResponse } from 'next/server'

// Cierra el hueco de mayúsculas en /prototipos. Las reglas de headers() de next.config.mjs
// casan sin distinguir mayúsculas en el edge de Vercel (no respeta experimental.
// caseSensitiveRoutes), así que /PROTOTIPOS/... recibía SAMEORIGIN y frame-ancestors 'self'.
// Ninguna regla de headers() puede separar las dos grafías; este proxy sí, porque compara
// el segmento con ===. Solo corre en /prototipos en cualquier grafía (ver `config`), no en
// el resto de peticiones.
//
// Si el primer segmento no es literalmente `prototipos`, responde 404 con DENY. La ruta
// real no existe en esa grafía (el enrutado ya distingue mayúsculas), así que el 404 es el
// mismo estado que daba antes, ahora sin permiso de marco. Las cabeceras de la respuesta
// del proxy se aplican después de las de next.config y ganan con la misma clave.
const RUTA_LITERAL = 'prototipos'

export function proxy(request) {
  const primero = request.nextUrl.pathname.split('/')[1]
  if (primero === RUTA_LITERAL) return NextResponse.next()
  return new NextResponse('Not Found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    },
  })
}

// El matcher admite cualquier grafía de «prototipos» (clases [pP]...) para que dé igual que
// el matcher del edge distinga mayúsculas o no: la decisión la toma `proxy` arriba.
export const config = {
  matcher: ['/:segmento([pP][rR][oO][tT][oO][tT][iI][pP][oO][sS])/:resto*'],
}
