// Conservación de los mensajes de contacto: crea y verifica el índice TTL y rellena
// el vencimiento de los mensajes anteriores al índice.
//
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs            (simulación)
//   node --env-file=.env.local scripts/conservacion-mensajes.mjs --aplicar  (escribe)
//
// No imprime direcciones ni contenido: solo cuántos documentos toca.
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import ModeloContacto from '../lib/models/ContactMessage.js'
import { planRellenoVencimiento } from '../lib/conservacion-mensajes.js'

export const aplicar = process.argv.includes('--aplicar')

// La simulación no debe escribir nada, ni siquiera esquema: autoIndex evita los índices al
// conectar y autoCreate evita el createCollection que Mongoose lanza por cada modelo.
// Con --aplicar el índice se pide de forma explícita.
export const OPCIONES_CONEXION = {
  serverSelectionTimeoutMS: 10_000,
  autoIndex: false,
  autoCreate: false,
}

// El índice del modelo se declara con expireAfterSeconds 0. Cualquier otro valor deja los
// documentos sin caducar (o caduca antes de tiempo), así que no basta con que exista.
export function indiceTtlValido(indices = []) {
  return (
    indices.find(
      (indice) => indice.key?.vencimiento === 1 && indice.expireAfterSeconds === 0,
    ) || null
  )
}

export async function conservarMensajes({
  ContactMessage,
  escribir = false,
  log = console.log,
  simulacionPrevia = null,
  ahora = new Date(),
} = {}) {
  // Con --aplicar NO se recalcula nada: se escribe el plan de la simulación, tal cual se
  // enseñó. Un mensaje que entre entre una y otra no está en el plan y no se toca.
  if (escribir) {
    return aplicarPlanFijo({ ContactMessage, log, simulacionPrevia, ahora })
  }

  // Los que no tienen vencimiento, los sin confirmar (pueden seguir a 12 meses) y los que
  // aún guardan el token en claro. El plan decide cuáles necesitan cambio de verdad.
  const pendientes = await ContactMessage.find(
    {
      $or: [
        { vencimiento: null },
        { confirmado: false },
        { token: { $exists: true, $ne: null } },
      ],
    },
    { createdAt: 1, confirmado: 1, vencimiento: 1, token: 1, tokenHash: 1 },
  ).lean()
  const plan = planRellenoVencimiento(pendientes)
  const sinVencimiento = pendientes.filter((doc) => !doc.vencimiento).length
  // Un vencimiento que ya pasó haría que el índice TTL borrara el mensaje en cuanto se escriba.
  const vencidos = plan.filter((c) => c.vencimiento && c.vencimiento.getTime() <= ahora.getTime()).length
  // El TTL se aplica a TODA la colección, no solo al plan: los ya vencidos que no pasan por
  // aquí (confirmados con su fecha y sin token) se cuentan aparte, en solo lectura, para que
  // se vean antes de autorizar el --aplicar.
  const vencidosGuardados = await ContactMessage.countDocuments({ vencimiento: { $lte: ahora } })

  log(`Mensajes sin vencimiento: ${sinVencimiento}`)
  log(`Con vencimiento a corregir o rellenar: ${plan.filter((c) => c.vencimiento).length}`)
  log(`Con el token en claro por migrar a hash: ${plan.filter((c) => c.tokenHash).length}`)
  log(`Con el token en claro por vaciar (hash ya correcto): ${plan.filter((c) => c.limpiarToken).length}`)
  log(`Mensajes ya vencidos en el plan: ${vencidos}`)
  log(`Mensajes ya vencidos guardados en la colección: ${vencidosGuardados}`)

  log('Simulación. Ejecuta con --aplicar para escribir.')
  return { aplicado: false, simulacion: true, ttl: null, plan, restantes: sinVencimiento, vencidos, vencidosGuardados }
}

// ¿Sigue el mensaje cumpliendo la condición con la que entró en el plan?
function sigueCumpliendo(cambio, actual) {
  if (!actual) return false
  if (cambio.vencimiento) {
    if (cambio.vencimientoAnterior) {
      if (actual.confirmado !== false) return false
      if (!actual.vencimiento || actual.vencimiento.getTime() !== cambio.vencimientoAnterior.getTime()) {
        return false
      }
    } else if (actual.vencimiento != null) {
      return false
    }
  }
  return true
}

function filtroDe({ id, vencimiento, vencimientoAnterior }) {
  // Sin vencimiento: solo se rellena si sigue vacío. Corrección de un sin confirmar:
  // solo si sigue sin confirmar y con el valor que se leyó (si lo confirmaron
  // entretanto, ya tiene su vencimiento de 12 meses y no se pisa).
  const filter = { _id: id }
  if (vencimiento) {
    if (vencimientoAnterior) {
      filter.vencimiento = vencimientoAnterior
      filter.confirmado = false
    } else {
      filter.vencimiento = null
    }
  }
  return filter
}

async function aplicarPlanFijo({ ContactMessage, log, simulacionPrevia, ahora }) {
  // Antes de tocar nada: la simulación de esta misma ejecución y ningún
  // mensaje que el índice TTL fuera a borrar al instante.
  if (!simulacionPrevia || simulacionPrevia.simulacion !== true) {
    log('--aplicar exige haber corrido la simulación en esta misma ejecución. No se escribe nada.')
    return { aplicado: false, ttl: null, plan: [], vencidos: 0, error: 'sin-simulacion' }
  }
  const plan = simulacionPrevia.plan
  const vencidos = plan.filter((c) => c.vencimiento && c.vencimiento.getTime() <= ahora.getTime()).length
  if (vencidos > 0) {
    log(
      `Hay ${vencidos} mensajes ya vencidos: escribir su vencimiento los borraría al instante. ` +
        'No se escribe nada; revisa antes si deben conservarse.',
    )
    return { aplicado: false, ttl: null, plan, vencidos, error: 'vencidos' }
  }

  // Relectura solo de los _id del plan (no una segunda lectura completa): si alguno ya
  // no cumple, algo se ha movido desde la simulación y no se escribe nada.
  if (plan.length > 0) {
    const actuales = await ContactMessage.find(
      { _id: { $in: plan.map((c) => c.id) } },
      { confirmado: 1, vencimiento: 1 },
    ).lean()
    const porId = new Map(actuales.map((doc) => [String(doc._id), doc]))
    const movidos = plan.filter((c) => !sigueCumpliendo(c, porId.get(String(c.id)))).length
    if (movidos > 0) {
      log(
        `${movidos} mensajes del plan ya no cumplen la condición de la simulación. ` +
          'No se escribe nada; repite la simulación.',
      )
      return { aplicado: false, ttl: null, plan, vencidos, error: 'plan-movido' }
    }
  }

  // El índice va antes del relleno: si la creación falla, no se escriben fechas que
  // nada vaya a caducar y el script puede repetirse sin dejar trabajo a medias.
  // Se lee primero: si el TTL ya existe no se llama a createIndexes(), que activaría
  // índices del modelo que no estuvieran activos (y borraría lo vencido sin haberlo contado).
  let ttl = indiceTtlValido(await ContactMessage.collection.indexes())
  if (ttl) {
    log(`Índice TTL ya existente: ${ttl.name}. No se toca.`)
  } else {
    // El TTL se aplica a toda la colección. Si ya hay documentos vencidos guardados (no solo
    // los del plan), crear el índice los borraría al instante sin haberlos contado ni
    // enseñado: no se crea el índice ni se escribe nada.
    const vencidosGuardados = await ContactMessage.countDocuments({ vencimiento: { $lte: ahora } })
    if (vencidosGuardados > 0) {
      log(
        `Hay ${vencidosGuardados} mensajes ya vencidos guardados en la colección: el índice ` +
          'TTL los borraría al instante al crearse. No se crea el índice ni se escribe nada; ' +
          'revisa antes si deben conservarse.',
      )
      return {
        aplicado: false,
        ttl: null,
        plan,
        vencidos,
        vencidosGuardados,
        error: 'vencidos-guardados',
      }
    }
    log(
      `Se va a crear el índice TTL de vencimiento (no existe o no es válido). ` +
        `Mensajes del plan vencidos al crearse: ${vencidos}. ` +
        `Vencidos ya guardados: ${vencidosGuardados}. ` +
        `Plan: ${plan.length} cambios.`,
    )
    await ContactMessage.createIndexes()
    ttl = indiceTtlValido(await ContactMessage.collection.indexes())
    if (!ttl) {
      log('Índice TTL: no se ha podido crear o no exige expireAfterSeconds 0')
      return { aplicado: false, ttl: null, plan, error: 'ttl' }
    }
    log(`Índice TTL creado: ${ttl.name}`)
  }

  let modificados = 0
  if (plan.length > 0) {
    const resultado = await ContactMessage.bulkWrite(
      plan.map((cambio) => {
        const { vencimiento, tokenHash, limpiarToken } = cambio
        const $set = {}
        const update = { $set }
        if (vencimiento) $set.vencimiento = vencimiento
        // Migración del token: se escribe el hash y solo entonces se vacía el claro.
        if (tokenHash) {
          $set.tokenHash = tokenHash
          update.$unset = { token: 1 }
        } else if (limpiarToken) {
          // El hash ya está bien: solo se vacía el claro, sin recalcular nada.
          update.$unset = { token: 1 }
        }
        return { updateOne: { filter: filtroDe(cambio), update } }
      }),
    )
    modificados = resultado.modifiedCount
    log(`Actualizados: ${modificados} de ${plan.length} del plan`)
    if (modificados !== plan.length) {
      log(`El plan simulado tenía ${plan.length} cambios y se han escrito ${modificados}. Revisa antes de repetir.`)
      return { aplicado: true, ttl, plan, modificados, error: 'modificados' }
    }
  }

  const restantes = await ContactMessage.countDocuments({ vencimiento: null })
  log(`Sin vencimiento tras el relleno: ${restantes}`)
  if (restantes > 0) {
    log(`${restantes} mensajes sin vencimiento no estaban en el plan simulado y se han quedado fuera. Repite la simulación.`)
  }
  return { aplicado: true, ttl, plan, modificados, restantes, fuera: restantes }
}

async function principal() {
  if (!process.env.MONGODB_URI) {
    console.error('Falta MONGODB_URI. Pásala con --env-file=.env.local')
    process.exitCode = 1
    return
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, OPCIONES_CONEXION)
    // La simulación va siempre primero, también con --aplicar: la escritura la exige.
    const simulacion = await conservarMensajes({ ContactMessage: ModeloContacto, escribir: false })
    if (!aplicar) return
    const resultado = await conservarMensajes({
      ContactMessage: ModeloContacto,
      escribir: true,
      simulacionPrevia: simulacion,
    })
    if (resultado.error || !resultado.ttl || resultado.restantes > 0) process.exitCode = 1
  } catch (err) {
    console.error('Conservación:', err.message)
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}

const ejecutadoDirectamente =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href

if (ejecutadoDirectamente) {
  await principal()
}
