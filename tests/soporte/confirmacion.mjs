// El POST de confirmación tal como lo manda el navegador tras abrir el enlace: el código en la
// cookie y, en el formulario, el identificador que la acompaña.
import { NextRequest } from 'next/server.js'

export const INTENTO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
export const VISTA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
export const cookieDe = (token) => `ac_confirmacion=${token}.${INTENTO}.${VISTA}`

export const envioConfirmacion = (token, { headers, body } = {}) =>
  new NextRequest('https://always.test/api/contact/confirm', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie: cookieDe(token),
      ...headers,
    },
    body: body ?? new URLSearchParams({ intento: INTENTO }).toString(),
  })
