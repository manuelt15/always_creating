import Link from 'next/link'
import { cookies } from 'next/headers'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { leerConfirmacion } from '@/lib/confirmacion-navegador'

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
    // Cookie que falta, caducada o sustituida por la de otro enlace.
    aviso: 'Vuelve a abrir el enlace del correo en este navegador para confirmar.',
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
  const { estado, vista } = await searchParams
  // El formulario solo se pinta con la cookie del enlace que abrió esta pantalla; el código no
  // pasa por la página. Una `vista` repetida llega como lista y no coincide.
  const cookie = estado === 'pendiente' ? leerConfirmacion(await cookies()) : null
  const confirmacion = cookie && cookie.vista === vista ? cookie : null
  const clave = estado === 'pendiente' && !confirmacion ? 'invalido' : estado
  const { etiqueta, titulo, texto, aviso } = ESTADOS[clave] || ESTADOS.invalido

  return (
    <>
      <Navbar />

      <main id="main">
        <section className="shell py-20 sm:py-28">
          <p className="label text-accent">{etiqueta}</p>
          <h1 className="mt-4 max-w-[18ch] text-title text-paper">{titulo}</h1>
          <p className="body-copy mt-6 max-w-[46ch]">{texto}</p>
          {aviso ? <p className="body-copy mt-4 max-w-[46ch]">{aviso}</p> : null}
          {confirmacion ? (
            <form action="/api/contact/confirm" method="post" className="mt-10">
              <input type="hidden" name="intento" value={confirmacion.intento} />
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
