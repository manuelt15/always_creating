// El escritorio entero, tal cual: un HTML autónomo servido desde public/prototipos/aqua.
// El vídeo de la Terminal va aparte (terminal.mp4) porque la CSP no admite vídeo en data:.
//
// Para actualizarlo: copiar el HTML nuevo a public/prototipos/aqua/index.html y cambiar el
// src en base64 del <video> por terminal.mp4.

export default function Aqua() {
  return (
    <figure className="-mx-4 sm:mx-0">
      <iframe
        src="/prototipos/aqua/index.html"
        title="Aqua, escritorio interactivo"
        className="block h-[620px] w-full border border-line bg-ink"
        loading="lazy"
      />
      <figcaption className="mt-3 px-4 text-[13px] leading-[1.6] text-ash sm:px-0">
        Homenaje a la interfaz Aqua de Mac OS X. El fondo y los iconos originales son de Apple. Este
        experimento no tiene relación con Apple ni cuenta con su respaldo.
      </figcaption>
    </figure>
  )
}
