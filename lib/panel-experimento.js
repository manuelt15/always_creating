// Lógica del panel lateral de experimentos (components/ExperimentPanel.jsx), sin DOM.

const CONSULTA_ESCRITORIO = '(min-width: 768px)'

// El panel sale de la derecha en escritorio y de abajo en móvil, y sigue al ancho.
export function vigilarLado(ventana, alCambiar) {
  const consulta = ventana.matchMedia(CONSULTA_ESCRITORIO)
  const avisar = () => alCambiar(consulta.matches ? 'right' : 'bottom')
  avisar()
  consulta.addEventListener('change', avisar)
  return () => consulta.removeEventListener('change', avisar)
}

// Next conserva el slot al navegar en blando (p. ej. a /privacidad): el panel solo
// se pinta en /lab/<slug>.
export function panelVisible(ruta) {
  return /^\/lab\/[^/]+\/?$/.test(ruta)
}

// Volver atrás una sola vez, y nada si el navegador ya salió de la ruta del panel.
export function crearCierre(volver, rutaActual) {
  let hecho = false
  return () => {
    if (hecho || !panelVisible(rutaActual())) return
    hecho = true
    volver()
  }
}
