import Link from 'next/link'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'

export const metadata = {
  title: 'Privacidad',
  description:
    'Qué datos recojo del formulario de contacto, para qué los uso, cuánto tiempo los guardo y cómo pedir su supresión o ejercicio de derechos.',
  alternates: { canonical: '/privacidad' },
  robots: { index: true, follow: true },
}

// Secciones de la política. Cada bloque es un h2 con su párrafo.
const SECCIONES = [
  {
    titulo: 'Quién responde',
    parrafos: [
      'El responsable del tratamiento es Manuel Torres, 28012 Madrid, España. Puedes escribirle a contact.manueltorres@gmail.com.',
    ],
  },
  {
    titulo: 'Para qué los uso',
    parrafos: [
      'Solo para responder a los mensajes que envías desde el formulario de contacto de este sitio. No hay ninguna otra finalidad.',
    ],
  },
  {
    titulo: 'Qué datos recojo',
    parrafos: [
      'Tu nombre, tu correo electrónico, el texto del mensaje y, si lo eliges al enviarlo, el experimento sobre el que comentas. Nada más.',
    ],
  },
  {
    titulo: 'En qué se basa',
    parrafos: [
      'En tu consentimiento como interesado (art. 6.1.a del RGPD). Lo prestas al enviar el mensaje y al confirmar el correo que te mando después. Si no lo confirmas, el mensaje se borra.',
    ],
  },
  {
    titulo: 'Quién los trata',
    parrafos: [
      'Resend se ocupa del envío de los correos y MongoDB Atlas del alojamiento de la base de datos en la UE. Los dos actúan como encargados del tratamiento, con el contrato de encargo aceptado. No cedo tus datos a terceros ni los uso para publicidad.',
    ],
  },
  {
    titulo: 'Cuánto tiempo los guardo',
    parrafos: [
      'Los mensajes se guardan 12 meses desde que llegan. El enlace de confirmación caduca a los 7 días. Si el correo de confirmación no se puede enviar, el mensaje se borra.',
    ],
  },
  {
    titulo: 'Tus derechos',
    parrafos: [
      'Puedes pedir el acceso, la rectificación, la supresión, la oposición, la limitación o la portabilidad de tus datos escribiendo a contact.manueltorres@gmail.com. Si no estás conforme con la respuesta, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).',
    ],
  },
  {
    titulo: 'Cookies',
    parrafos: [
      'No hay cookies de analítica ni de publicidad. En tu navegador se guarda la preferencia de tema, en el almacenamiento local.',
      'Al abrir el enlace de un mensaje, guardamos una cookie temporal durante un máximo de diez minutos para poder confirmarlo.',
    ],
  },
]

export default function PrivacidadPage() {
  return (
    <>
      <Navbar />

      <main id="main">
        <section className="shell pb-10 pt-10 sm:pb-12 sm:pt-14">
          <Link href="/" className="label transition-colors duration-150 hover:text-paper">
            Volver a always creating
          </Link>

          <p className="label mt-10 text-accent">Privacidad</p>
          <h1 className="mt-4 max-w-[20ch] text-title text-paper">
            Lo que pasa con lo que me escribes.
          </h1>
          <p className="body-copy mt-6 max-w-[52ch]">
            Esta es la política de privacidad de always creating. Está escrita para que se entienda a
            la primera y sin letra pequeña.
          </p>
        </section>

        <section className="pb-20 sm:pb-28">
          <div className="shell">
            <div className="border border-line bg-surface">
              {SECCIONES.map((seccion, indice) => (
                <div
                  key={seccion.titulo}
                  className={
                    indice === 0
                      ? 'px-4 py-6 sm:px-6 sm:py-8'
                      : 'border-t border-line px-4 py-6 sm:px-6 sm:py-8'
                  }
                >
                  <h2 className="font-serif text-[clamp(1.5rem,2.6vw,2.2rem)] leading-[1.1] tracking-[-0.015em] text-paper">
                    {seccion.titulo}
                  </h2>
                  {seccion.parrafos.map((parrafo) => (
                    <p key={parrafo} className="body-copy mt-4 max-w-[62ch]">
                      {parrafo}
                    </p>
                  ))}
                </div>
              ))}
            </div>

            <p className="body-copy mt-8 max-w-[62ch]">
              Si algo aquí no está claro, escríbeme a contact.manueltorres@gmail.com y lo arreglo.
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </>
  )
}
