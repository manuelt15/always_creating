// Espía de entregarConfirmacion: la prueba de la ruta comprueba qué documento y qué
// destinatario recibe la entrega, y decide si responde bien o mal.
import estado from './estado.mjs'

export async function entregarConfirmacion(args) {
  estado.entregas.push(args)
  if (estado.entregaComportamiento) return estado.entregaComportamiento(args)
  return estado.entregaResultado
}

export function construirCorreos() {
  return []
}
