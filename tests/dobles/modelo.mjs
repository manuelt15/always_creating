// Doble del modelo ContactMessage. Aplica los filtros por igualdad campo a campo, como
// Mongo, para no ser más permisivo que la realidad: findOne({ token }) no puede
// devolver un documento que el filtro real descartaría.
import estado from './estado.mjs'

let siguiente = 1

const esOperador = (valor) =>
  valor !== null && typeof valor === 'object' && !(valor instanceof Date) &&
  Object.keys(valor).some((clave) => clave.startsWith('$'))

const comoNumero = (valor) => (valor instanceof Date ? valor.getTime() : valor)

// Igualdad y los operadores que usan las rutas ($gt, $lt, $ne, $exists). null casa con ausente.
function coincideCampo(real, valor) {
  if (!esOperador(valor)) {
    if (valor === null) return real === null || real === undefined
    // Dos Date son iguales si marcan el mismo instante, como en Mongo.
    if (valor instanceof Date && real instanceof Date) return real.getTime() === valor.getTime()
    return real === valor
  }
  return Object.entries(valor).every(([operador, esperado]) => {
    if (operador === '$lt') return real != null && comoNumero(real) < comoNumero(esperado)
    if (operador === '$gt') return real != null && comoNumero(real) > comoNumero(esperado)
    if (operador === '$ne') return esperado === null ? real != null : real !== esperado
    if (operador === '$exists') return (real !== undefined) === esperado
    throw new Error(`El doble no soporta ${operador}`)
  })
}

function coincide(doc, filtro = {}) {
  if (!doc) return false
  return Object.entries(filtro).every(([campo, valor]) => {
    // $or: basta con que cumpla una de las ramas, como en Mongo.
    if (campo === '$or') return valor.some((rama) => coincide(doc, rama))
    return coincideCampo(doc[campo], valor)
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
    if (!coincide(estado.doc, filtro)) return null
    // Con el gancho, el llamador recibe una copia y el gancho puede cambiar el documento
    // «de la base» después: la carrera entre leer y actualizar.
    if (!estado.despuesDeFindOne && !estado.modeloVivo) return estado.doc
    // Modo vivo: el documento es una fila que los updates modifican de verdad y el llamador
    // recibe una copia, como con Mongo. Sirve para probar cortes y peticiones simultáneas.
    if (estado.modeloVivo) return { ...estado.doc }
    const leido = { ...estado.doc }
    estado.despuesDeFindOne(estado.doc)
    return leido
  },

  async findOneAndUpdate(filtro, actualizacion, opciones) {
    estado.actualizacionesAtomica.push({ filtro, actualizacion, opciones })
    if (estado.modeloVivo) {
      if (!coincide(estado.doc, filtro)) return null
      Object.assign(estado.doc, actualizacion)
      // Gancho: la escritura en la base tarda lo que tarde (la prueba decide cuánto).
      estado.trasActualizarAtomico?.(filtro, actualizacion)
      return { ...estado.doc }
    }
    return coincide(estado.doc, filtro) ? estado.confirmado : null
  },

  async updateOne(filtro, actualizacion) {
    estado.actualizaciones.push({ filtro, actualizacion })
    // Gancho para simular que la base falla al escribir (la prueba decide cuándo).
    if (estado.falloActualizacion?.(filtro, actualizacion)) throw new Error('fallo de escritura')
    if (estado.modeloVivo) {
      if (!coincide(estado.doc, filtro)) return { matchedCount: 0, modifiedCount: 0 }
      Object.assign(estado.doc, actualizacion)
    }
    return { matchedCount: 1, modifiedCount: 1 }
  },

  async deleteOne(filtro) {
    estado.borrados.push(filtro)
    return { deletedCount: 1 }
  },
}

export default Modelo
