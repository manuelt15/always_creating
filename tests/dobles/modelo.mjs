// Doble del modelo ContactMessage. Aplica los filtros por igualdad campo a campo, como
// Mongo, para no ser más permisivo que la realidad: findOne({ token }) no puede
// devolver un documento que el filtro real descartaría.
import estado from './estado.mjs'

let siguiente = 1

function coincide(doc, filtro = {}) {
  if (!doc) return false
  return Object.entries(filtro).every(([campo, valor]) => {
    // $or: basta con que cumpla una de las ramas, como en Mongo.
    if (campo === '$or') return valor.some((rama) => coincide(doc, rama))
    return doc[campo] === valor
  })
}

const Modelo = {
  async create(datos) {
    if (estado.falloCreate) throw estado.falloCreate
    const doc = { _id: `id-${siguiente}`, ...datos }
    siguiente += 1
    estado.creados.push({ datos, doc })
    return doc
  },

  async findOne(filtro) {
    if (estado.falloFindOne) throw estado.falloFindOne
    estado.consultas.push(filtro)
    return coincide(estado.doc, filtro) ? estado.doc : null
  },

  async findOneAndUpdate(filtro, actualizacion, opciones) {
    estado.actualizacionesAtomica.push({ filtro, actualizacion, opciones })
    return coincide(estado.doc, filtro) ? estado.confirmado : null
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
