// Entre el GET del enlace y el POST del botón, el código viaja en una cookie breve y no en la
// dirección de la pantalla. Lo comparten la ruta y la página.
import { TOKEN_REGEX } from '@/lib/token-confirmacion'

export const COOKIE_CONFIRMACION = 'ac_confirmacion'
export const VIDA_COOKIE_S = 600

// Sin `domain`: la cookie es solo de este host. En producción va siempre con Secure.
export function opcionesCookie(request) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production' || new URL(request.url).protocol === 'https:',
  }
}

// `cookies` es `request.cookies` en la ruta o `await cookies()` en la página. El valor es
// `<código>.<identificador de formulario>.<identificador de vista>`, tres UUID; cualquier otra
// forma no vale. La vista va en la dirección de la pantalla: no es secreta ni autoriza el envío.
export function leerConfirmacion(cookies) {
  const partes = cookies.get(COOKIE_CONFIRMACION)?.value?.split('.')
  if (partes?.length !== 3 || !partes.every((parte) => TOKEN_REGEX.test(parte))) return null
  const [token, intento, vista] = partes
  return { token, intento, vista }
}
