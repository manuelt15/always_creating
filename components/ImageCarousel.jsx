'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselViewport,
} from '@ui-sdk/react/carousel'

const BOTON =
  'grid h-11 w-11 place-items-center border border-line text-paper press hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-40'

// Un diseño con varias imágenes: una a la vista y las demás al lado, sin alargar la página.
export default function ImageCarousel({ title, images }) {
  const [pagina, setPagina] = useState(1)

  return (
    <Carousel aria-label={`Imágenes de ${title}`} page={pagina} onPageChange={setPagina}>
      <CarouselViewport className="carrusel-ventana">
        <CarouselContent className="flex">
          {images.map((image, i) => (
            <CarouselItem key={image.src} aria-label={`${i + 1} de ${images.length}`} className="basis-full">
              <figure>
                <div className="border border-line bg-ink">
                  <img
                    src={image.src}
                    alt={image.alt}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="mx-auto block h-auto max-h-[70vh] w-auto max-w-full"
                  />
                </div>
                {image.caption ? <figcaption className="label mt-3">{image.caption}</figcaption> : null}
              </figure>
            </CarouselItem>
          ))}
        </CarouselContent>
      </CarouselViewport>

      <div className="mt-4 flex items-center gap-2">
        <CarouselPrevious aria-label="Imagen anterior" className={BOTON}>
          <ChevronLeft aria-hidden="true" size={18} strokeWidth={1.5} />
        </CarouselPrevious>
        <CarouselNext aria-label="Imagen siguiente" className={BOTON}>
          <ChevronRight aria-hidden="true" size={18} strokeWidth={1.5} />
        </CarouselNext>
        <p aria-hidden="true" className="label ml-2 tabular-nums">
          {pagina} / {images.length}
        </p>
      </div>
    </Carousel>
  )
}
