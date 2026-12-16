// Doble del paquete `resend` para probar lib/resend.js sin red. Apunta lo que recibe
// cada envío y puede lanzar, que es lo que el SDK real hace si la red se cae.
import estado from './estado.mjs'

export class Resend {
  constructor(apiKey) {
    this.apiKey = apiKey
    this.emails = {
      send: async (params, opciones) => {
        estado.sdkLlamadas.push(params)
        estado.sdkOpciones.push(opciones)
        if (estado.sdkLanza) throw estado.sdkLanza
        return estado.respuestaSdk
      },
    }
  }
}
