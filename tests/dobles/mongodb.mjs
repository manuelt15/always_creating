import estado from './estado.mjs'

export async function connectDB() {
  estado.conectado = true
  return {}
}
