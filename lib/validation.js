const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Topes del servidor. El navegador ya limita el mensaje, pero eso no protege la API:
// una petición directa puede saltarse el formulario.
export const MAX_NAME = 100;
export const MAX_EMAIL = 254;
export const MAX_MESSAGE = 2000;

export function validateEmail(email) {
  if (typeof email !== 'string' || email.trim() === '') {
    return { ok: false, error: 'Email is required' };
  }
  if (email.trim().length > MAX_EMAIL) {
    return { ok: false, error: 'Email too long' };
  }
  if (!EMAIL_REGEX.test(email.trim())) {
    return { ok: false, error: 'Invalid email' };
  }
  return { ok: true, error: null };
}

export const CONTACT_KINDS = ['idea', 'comment'];

export function validateContact(body, experimentSlugs = []) {
  const { name, email, message, kind = 'idea', about = '' } = body || {};
  if (typeof name !== 'string' || name.trim() === '') {
    return { ok: false, error: 'Name is required' };
  }
  if (name.length > MAX_NAME) {
    return { ok: false, error: 'Name too long' };
  }
  const emailCheck = validateEmail(email);
  if (!emailCheck.ok) {
    return emailCheck;
  }
  if (typeof message !== 'string' || message.trim() === '') {
    return { ok: false, error: 'Message is required' };
  }
  if (message.length > MAX_MESSAGE) {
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
