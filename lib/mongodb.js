import mongoose from 'mongoose'

const MONGODB_URI = process.env.MONGODB_URI

let cached = global.mongoose || { conn: null, promise: null }
global.mongoose = cached

export async function connectDB() {
  if (cached.conn) return cached.conn
  if (!MONGODB_URI) throw new Error('MONGODB_URI no definida en .env.local')
  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, { bufferCommands: false })
  }
  const promesa = cached.promise
  try {
    cached.conn = await promesa
  } catch (err) {
    // Una promesa rechazada no se reutiliza: la siguiente llamada reintenta.
    if (cached.promise === promesa) cached.promise = null
    throw err
  }
  return cached.conn
}
