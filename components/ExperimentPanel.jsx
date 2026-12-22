'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent } from '@ui-sdk/react/drawer'
import { crearCierre, panelVisible, vigilarLado } from '@/lib/panel-experimento'

export default function ExperimentPanel({ slug, number, children }) {
  const router = useRouter()
  const ruta = usePathname()
  const [lado, setLado] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const [cerrar] = useState(() =>
    crearCierre(
      () => router.back(),
      () => window.location.pathname,
    ),
  )

  useEffect(() => vigilarLado(window, setLado), [])

  // El Drawer se monta cerrado y se abre en el siguiente paso: si nace abierto, aparece de golpe.
  const montado = lado !== null
  useEffect(() => {
    if (montado) setAbierto(true)
  }, [montado])

  // Con el atrás del navegador el panel desaparece sin cerrarse: el foco vuelve a la card.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return
        document.querySelector(`a[href="/lab/${slug}"]`)?.focus({ preventScroll: true })
      })
    },
    [slug],
  )

  if (!lado || !panelVisible(ruta)) return null

  return (
    // driver="pointer": el de scroll nativo, que sería el automático en móvil, ignora
    // data-drawer-no-drag.
    <Drawer
      side={lado}
      driver="pointer"
      open={abierto}
      onOpenChange={setAbierto}
      onOpenChangeComplete={(open) => !open && cerrar()}
    >
      <DrawerBackdrop className="panel-backdrop" />
      <DrawerContent
        className="panel-experimento"
        initialFocus="content"
        finalFocus={() => document.querySelector(`a[href="/lab/${slug}"]`)}
      >
        {lado === 'bottom' ? <div className="panel-barrita" aria-hidden /> : null}

        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line py-1 pl-5 pr-2 sm:pl-8 sm:pr-5">
          <p className="label text-accent">E/{number}</p>
          <DrawerClose
            aria-label="Cerrar"
            className="grid h-11 w-11 shrink-0 place-items-center text-ash press hover:text-paper focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
          >
            <X aria-hidden="true" size={18} strokeWidth={1.5} />
          </DrawerClose>
        </div>

        <div
          data-drawer-no-drag
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
