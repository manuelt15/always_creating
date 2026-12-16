import estado from './estado.mjs'

export const FROM_EMAIL = 'from@alwayscreating.test'
export const NOTIFY_EMAIL = 'avisos@alwayscreating.test'

export async function sendEmail(params, opciones) {
  estado.envios.push(params)
  estado.enviosOpciones.push(opciones)
  return estado.respuestaEnvio(params)
}
