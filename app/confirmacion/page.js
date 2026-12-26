import Link from 'next/link'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { TOKEN_REGEX } from '@/lib/token-confirmacion'

export const metadata = {
  title: 'Confirmación',
  robots: { index: false },
}

// Llega aquí desde /api/contact/confirm, que redirige con el resultado.
const ESTADOS = {
  pendiente: {
    etiqueta: 'Un paso más',
    titulo: 'Solo falta que lo confirmes.',
    texto: 'Tu mensaje está guardado, pero no me llega hasta que pulses el botón. Nada más.',
  },
  ok: {
    etiqueta: 'Confirmado',
    titulo: 'Tu mensaje está en camino.',
    texto: 'Gracias por pasar. Te he mandado una copia a tu correo. Lo leo todo, y si hay algo que contestar, te escribo.',
  },
  'en-curso': {
    etiqueta: 'Confirmación en curso',
    titulo: 'La entrega sigue pendiente.',
    texto: 'Si no te llega la copia, espera cinco minutos y vuelve a abrir el enlace del correo.',
  },
  usado: {
    etiqueta: 'Enlace no disponible',
    titulo: 'Este enlace ya no permite confirmar.',
    texto: 'Si no recibiste una copia de tu mensaje, puedes volver a escribir desde el formulario.',
  },
  invalido: {
    etiqueta: 'Enlace no válido',
    titulo: 'A este enlace le falta algo.',
    texto: 'Copia el enlace completo del correo, o vuelve a escribir desde el formulario.',
  },
  error: {
    etiqueta: 'Algo ha fallado',
    titulo: 'No he podido confirmar el mensaje.',
    texto: 'Prueba otra vez en un rato con el mismo enlace del correo.',
  },
  limite: {
    etiqueta: 'Demasiados intentos',
    titulo: 'Espera un momento.',
    texto: 'Han llegado muchas peticiones seguidas desde aquí. Prueba otra vez en unos minutos con el mismo enlace del correo.',
  },
}

export default async function ConfirmacionPage({ searchParams }) {
  const { estado, token } = await searchParams
  // El formulario solo se pinta con un token que tenga forma de token.
  const confirmable =
    estado === 'pendiente' && typeof token === 'string' && TOKEN_REGEX.test(token)
  const clave = estado === 'pendiente' && !confirmable ? 'invalido' : estado
  const { etiqueta, titulo, texto } = ESTADOS[clave] || ESTADOS.invalido

  return (
    <>
      <Navbar />

      <main id="main">
        <section className="shell py-20 sm:py-28">
          <p className="label text-accent">{etiqueta}</p>
          <h1 className="mt-4 max-w-[18ch] text-title text-paper">{titulo}</h1>
          <p className="body-copy mt-6 max-w-[46ch]">{texto}</p>
          {confirmable ? (
            <form action="/api/contact/confirm" method="post" className="mt-10">
              <input type="hidden" name="token" value={token} />
              <button type="submit" className="btn-primary">
                Confirmar mi correo
              </button>
            </form>
          ) : (
            <Link href="/#experimentos" className="btn-primary mt-10">
              Ver los experimentos
            </Link>
          )}
        </section>
      </main>

      <Footer />
    </>
  )
}
