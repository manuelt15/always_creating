// Doble del modelo ContactMessage. Registra cada llamada para que la prueba pueda
// comprobar qué se guardó, qué se buscó y qué se actualizó, sin tocar Mongo.
import estado from './estado.mjs'

let siguiente = 1

const Modelo = {
  async create(datos) {
    const doc = { _id: `id-${siguiente}`, ...datos }
    siguiente += 1
    estado.creados.push({ datos, doc })
    return doc
  },

  async findOne(filtro) {
    estado.consultas.push(filtro)
    return estado.doc
  },

  async findOneAndUpdate(filtro, actualizacion, opciones) {
    estado.actualizacionesAtomica.push({ filtro, actualizacion, opciones })
    return estado.confirmado
  },

  async updateOne(filtro, actualizacion) {
    estado.actualizaciones.push({ filtro, actualizacion })
    return { matchedCount: 1, modifiedCount: 1 }
  },

  async deleteOne(filtro) {
    estado.borrados.push(filtro)
    return { deletedCount: 1 }
  },
}

export default Modelo
