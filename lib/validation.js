// Sin espacios ni @, y sin los caracteres que en un `mailto:` abren campos o rompen la
// dirección: ? & = % # , ; : / \. Una dirección real no los lleva y así no hay forma de
// colar `?cc=` o `&bcc=` por el formulario.
const EMAIL_REGEX = /^[^\s@?&=%#,;:/\\]+@[^\s@?&=%#,;:/\\]+\.[^\s@?&=%#,;:/\\]+$/;

// Topes del servidor. El navegador ya limita el mensaje, pero eso no protege la API:
// una petición directa puede saltarse el formulario.
export const MAX_NAME = 100;
export const MAX_EMAIL = 254;
export const MAX_MESSAGE = 2000;

// Quita los caracteres de formato invisibles: toda la categoría Unicode Cf (guion blando
// U+00AD, marcas y overrides bidireccionales U+200E/F y U+202A-E, U+2066-9, operadores
// invisibles U+2061-4, U+200B-D, U+2060, BOM...). No toca los controles (\p{Cc}), así que
// los saltos de línea de un mensaje con párrafos se quedan. trim() no los quita, así que
// un nombre o un mensaje hecho solo de ellos parecía relleno válido y acababa pintado en
// el correo. No recorta espacios: de eso se encarga quien valida.
export function limpiarTexto(valor) {
  if (typeof valor !== 'string') return valor;
  return valor.normalize('NFC').replace(/\p{Cf}/gu, '');
}

export function validateEmail(email) {
  const limpio = limpiarTexto(email);
  if (typeof limpio !== 'string' || limpio.trim() === '') {
    return { ok: false, error: 'Email is required' };
  }
  if (limpio.trim().length > MAX_EMAIL) {
    return { ok: false, error: 'Email too long' };
  }
  if (!EMAIL_REGEX.test(limpio.trim())) {
    return { ok: false, error: 'Invalid email' };
  }
  return { ok: true, error: null };
}

export const CONTACT_KINDS = ['idea', 'comment'];

export function validateContact(body, experimentSlugs = []) {
  const { name, email, message, kind = 'idea', about = '' } = body || {};
  const nombre = limpiarTexto(name);
  const mensaje = limpiarTexto(message);
  if (typeof nombre !== 'string' || nombre.trim() === '') {
    return { ok: false, error: 'Name is required' };
  }
  if (nombre.length > MAX_NAME) {
    return { ok: false, error: 'Name too long' };
  }
  const emailCheck = validateEmail(email);
  if (!emailCheck.ok) {
    return emailCheck;
  }
  if (typeof mensaje !== 'string' || mensaje.trim() === '') {
    return { ok: false, error: 'Message is required' };
  }
  if (mensaje.length > MAX_MESSAGE) {
    return { ok: false, error: 'Message too long' };
  }
  if (!CONTACT_KINDS.includes(kind)) {
    return { ok: false, error: 'Invalid kind' };
  }
  if (about !== '' && about !== null && !experimentSlugs.includes(about)) {
    return { ok: false, error: 'Unknown experiment' };
  }
  return { ok: true, error: null };
}
