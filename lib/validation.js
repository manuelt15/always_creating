const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Topes del servidor. El navegador ya limita el mensaje, pero eso no protege la API:
// una petición directa puede saltarse el formulario.
export const MAX_NAME = 100;
export const MAX_EMAIL = 254;
export const MAX_MESSAGE = 2000;

// Quita caracteres invisibles (Cf: U+200B, U+200C, U+200D, U+2060 y el BOM). trim() no
// los toca, así que un nombre o un mensaje hecho solo de ellos parecía relleno válido y
// acababa pintado en el correo. No recorta espacios: de eso se encarga quien valida.
export function limpiarTexto(valor) {
  if (typeof valor !== 'string') return valor;
  return valor.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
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
