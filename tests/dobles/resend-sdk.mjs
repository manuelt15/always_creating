// Doble del paquete `resend` para probar lib/resend.js sin red.
import estado from './estado.mjs'

export class Resend {
  constructor(apiKey) {
    this.apiKey = apiKey
    this.emails = {
      send: async () => estado.respuestaSdk,
    }
  }
}
