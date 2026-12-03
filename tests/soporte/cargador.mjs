const raiz = new URL('../../', import.meta.url)
const url = (relativa) => new URL(relativa, import.meta.url).href

const DOBLES = {
  '@/lib/mongodb': url('../dobles/mongodb.mjs'),
  '@/lib/models/ContactMessage': url('../dobles/modelo.mjs'),
  '@/lib/resend': url('../dobles/resend.mjs'),
}

function resolver(specifier, context, next) {
  if (DOBLES[specifier]) {
    return { url: DOBLES[specifier], shortCircuit: true }
  }

  // La ruta de confirmación importa `./entrega`: en su prueba se cambia por un espía
  // para ver el documento y el destinatario que recibe la entrega.
  if (
    process.env.AC_ESPIA_ENTREGA === '1' &&
    specifier === './entrega' &&
    context.parentURL?.endsWith('/app/api/contact/confirm/route.js')
  ) {
    return { url: url('../dobles/entrega-espia.mjs'), shortCircuit: true }
  }

  // El SDK de Resend se sustituye solo cuando la prueba lo pide (lib/resend.js).
  if (specifier === 'resend' && process.env.AC_DOBLE_RESEND === '1') {
    return { url: url('../dobles/resend-sdk.mjs'), shortCircuit: true }
  }

  // Los imports relativos del código de Next van sin extensión (`./cuerpo`). Solo en
  // ESM: en `require` de las dependencias, añadir .js rompe rutas internas de mongoose.
  const esRequire = context.conditions?.includes('require') ?? false
  if (
    !esRequire &&
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !/\.[cm]?js$/.test(specifier)
  ) {
    try {
      return next(`${specifier}.js`, context)
    } catch (err) {
      if (err?.code !== 'ERR_MODULE_NOT_FOUND') throw err
    }
  }

  // Next resuelve `next/server` con su propio empaquetador; Node necesita la extensión.
  if (specifier === 'next/server') {
    return next('next/server.js', context)
  }

  if (specifier.startsWith('@/')) {
    const relativa = specifier.slice(2)
    const destino = new URL(relativa, raiz)
    if (!destino.pathname.endsWith('.js')) destino.pathname += '.js'
    return next(destino.href, context)
  }

  return next(specifier, context)
}

export const hooks = { resolve: resolver }
