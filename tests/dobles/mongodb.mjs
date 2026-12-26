// Doble de connectDB. Devuelve algo con la forma que usa lib/rate-limit.js
// (`conexion.connection.db.collection(nombre)`) y una colección en memoria que vive en
// `estado`, así dos cargas independientes de un módulo comparten el «almacén» igual que
// dos instancias de Vercel comparten Mongo.
import estado from './estado.mjs'

function coincide(doc, filtro) {
  return Object.entries(filtro).every(([campo, valor]) => {
    const real = doc[campo]
    if (real instanceof Date && valor instanceof Date) return real.getTime() === valor.getTime()
    return real === valor
  })
}

function aplicar(doc, cambio, { insertando }) {
  for (const [campo, delta] of Object.entries(cambio.$inc || {})) {
    doc[campo] = (doc[campo] || 0) + delta
  }
  if (insertando) Object.assign(doc, cambio.$setOnInsert || {})
  Object.assign(doc, cambio.$set || {})
}

function coleccion(nombre) {
  if (!estado.colecciones.has(nombre)) estado.colecciones.set(nombre, new Map())
  const docs = estado.colecciones.get(nombre)
  return {
    async findOneAndUpdate(filtro, cambio, opciones = {}) {
      if (estado.falloMongo) throw estado.falloMongo
      estado.antesDeContar?.(filtro, cambio)
      let doc = [...docs.values()].find((d) => coincide(d, filtro))
      let insertando = false
      if (!doc) {
        if (!opciones.upsert) return null
        doc = { _id: filtro._id }
        insertando = true
        docs.set(doc._id, doc)
      }
      // Un solo turno de evento, sin awaits entre leer y escribir: atómico, como Mongo.
      aplicar(doc, cambio, { insertando })
      return { ...doc }
    },
    async createIndex(clave, opciones) {
      if (estado.falloMongo) throw estado.falloMongo
      estado.intentosIndice += 1
      if (estado.falloIndice) throw estado.falloIndice
      estado.indices.push({ nombre, clave, opciones })
      return 'indice'
    },
    async deleteMany() {
      docs.clear()
      return { deletedCount: 0 }
    },
  }
}

export async function connectDB() {
  if (estado.falloMongo) throw estado.falloMongo
  estado.conectado = true
  return { connection: { db: { collection: coleccion } } }
}
