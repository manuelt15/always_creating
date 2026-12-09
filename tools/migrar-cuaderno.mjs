// Migración única: de sala de artistas a cuaderno personal (2026-11-15).
//
//   node --env-file=.env.local tools/migrar-cuaderno.mjs            (simulación, por defecto)
//   node --env-file=.env.local tools/migrar-cuaderno.mjs --aplicar  (escribe y borra)
//   --destino=<carpeta>  opcional; por defecto `.copias-migracion/` (ignorada por git)
//
// Simulación: cuenta qué haría y no escribe ni borra nada (ni siquiera los volcados).
// Con --aplicar:
//   1. Vuelca `artists` y `newslettersubscribers` a la carpeta de copia, ANTES de tocar nada.
//      Los suscriptores se copian porque `drop()` no se deshace y son datos que no se pueden
//      reconstruir; si un volcado falla, no se borra ninguna colección.
//   2. Borra `artists` y `newslettersubscribers`.
//   3. Da a los mensajes de contacto antiguos los campos nuevos (kind: 'idea', about: null).
//
// Los volcados llevan datos personales (nombres y correos): la carpeta por defecto está en
// .gitignore, los ficheros salen con permisos 0600 y CADUCAN a los 30 días de su fecha
// (la del nombre del fichero) o en cuanto compruebes la migración, lo primero que ocurra:
// bórralos entonces a mano. El script no imprime direcciones, solo cuántos documentos toca.
//
// Es idempotente: si las colecciones ya no existen, no hace nada con ellas.

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import mongoose from 'mongoose'

export const DESTINO_POR_DEFECTO = '.copias-migracion'
const COLECCIONES_A_BORRAR = ['artists', 'newslettersubscribers']

// Escribe en un temporal del mismo directorio creado ya con 0600 y lo renombra encima:
// no hay instante en que el contenido esté legible con otros permisos, ni siquiera si el
// destino existía con 0644 (el modo del fichero previo no se hereda: rename lo sustituye).
function escribirPrivado(archivo, contenido) {
  const temporal = join(dirname(archivo), `.${basename(archivo)}.${process.pid}.tmp`)
  rmSync(temporal, { force: true })
  try {
    writeFileSync(temporal, contenido, { mode: 0o600, flag: 'wx' })
    renameSync(temporal, archivo)
  } catch (err) {
    rmSync(temporal, { force: true })
    throw err
  }
}

export async function migrar({
  db,
  destino = DESTINO_POR_DEFECTO,
  escribir = false,
  fecha = new Date().toISOString().slice(0, 10),
  log = console.log,
} = {}) {
  const existentes = new Set((await db.listCollections().toArray()).map((c) => c.name))
  const presentes = COLECCIONES_A_BORRAR.filter((nombre) => existentes.has(nombre))

  // Primero se vuelcan todas; solo si todos los volcados salen bien se borra algo.
  const volcados = []
  for (const nombre of presentes) {
    const docs = await db.collection(nombre).find({}).toArray()
    if (!escribir) {
      log(`${nombre}: ${docs.length} documentos (se copiarían y se borraría la colección)`)
      continue
    }
    mkdirSync(destino, { recursive: true, mode: 0o700 })
    const archivo = join(destino, `always_creating-${nombre}-${fecha}.json`)
    escribirPrivado(archivo, JSON.stringify(docs, null, 2))
    volcados.push(nombre)
    log(`${nombre}: ${docs.length} copiados en ${archivo}`)
  }

  if (escribir) {
    for (const nombre of volcados) {
      await db.collection(nombre).drop()
      log(`${nombre}: borrada`)
    }
  }

  const filtro = { kind: { $exists: false } }
  let pendientes
  if (escribir) {
    pendientes = (
      await db.collection('contactmessages').updateMany(filtro, { $set: { kind: 'idea', about: null } })
    ).modifiedCount
    log(`contactmessages: ${pendientes} mensajes con los campos nuevos`)
  } else {
    pendientes = await db.collection('contactmessages').countDocuments(filtro)
    log(`contactmessages: ${pendientes} mensajes recibirían los campos nuevos`)
    log('Simulación. Ejecuta con --aplicar para escribir.')
  }
  return { aplicado: escribir, volcados, pendientes }
}

async function principal() {
  if (!process.env.MONGODB_URI) {
    console.error('Falta MONGODB_URI. Pásala con --env-file=.env.local')
    process.exitCode = 1
    return
  }
  const escribir = process.argv.includes('--aplicar')
  const arg = process.argv.find((a) => a.startsWith('--destino='))
  const destino = arg ? arg.slice('--destino='.length) : DESTINO_POR_DEFECTO

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })
    await migrar({ db: mongoose.connection.db, destino, escribir })
  } catch (err) {
    console.error('Migración:', err.message)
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
