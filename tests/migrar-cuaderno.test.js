// Hallazgo 012: la migración destructiva simula por defecto y solo escribe con --aplicar.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, writeFileSync, mkdtempSync, readdirSync, readFileSync, statSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrar, DESTINO_POR_DEFECTO } from '../tools/migrar-cuaderno.mjs'

let carpeta
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'migrar-'))
})
afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true })
})

function dbFalsa({ colecciones = ['artists', 'newslettersubscribers', 'contactmessages'], falloEn = null } = {}) {
  const eventos = []
  const datos = {
    artists: [{ _id: 1, name: 'A' }],
    newslettersubscribers: [{ _id: 1, email: 'ana@example.com' }, { _id: 2, email: 'b@example.com' }],
  }
  return {
    eventos,
    listCollections: () => ({ toArray: async () => colecciones.map((name) => ({ name })) }),
    collection: (nombre) => ({
      find: () => ({
        toArray: async () => {
          eventos.push(`find:${nombre}`)
          if (falloEn === nombre) throw new Error('fallo de lectura')
          return datos[nombre] ?? []
        },
      }),
      drop: async () => { eventos.push(`drop:${nombre}`) },
      countDocuments: async () => { eventos.push(`count:${nombre}`); return 3 },
      updateMany: async () => { eventos.push(`updateMany:${nombre}`); return { modifiedCount: 3 } },
    }),
  }
}

test('sin --aplicar no llama a drop() ni a updateMany() ni escribe ficheros', async () => {
  const db = dbFalsa()
  const lineas = []
  const r = await migrar({ db, destino: join(carpeta, 'copias'), escribir: false, log: (l) => lineas.push(l) })
  assert.equal(r.aplicado, false)
  assert.ok(!db.eventos.some((e) => e.startsWith('drop:')), db.eventos.join())
  assert.ok(!db.eventos.some((e) => e.startsWith('updateMany:')), db.eventos.join())
  assert.equal(existsSync(join(carpeta, 'copias')), false)
  assert.ok(lineas.some((l) => l.includes('Simulación')))
  assert.ok(lineas.every((l) => !l.includes('@')), 'la simulación no imprime correos')
})

test('el valor por defecto es simular: llamar sin escribir no borra nada', async () => {
  const db = dbFalsa()
  await migrar({ db, destino: join(carpeta, 'x'), log: () => {} })
  assert.ok(!db.eventos.some((e) => e.startsWith('drop:')))
})

test('con --aplicar copia las dos colecciones ANTES de borrarlas, con permisos 0600', async () => {
  const db = dbFalsa()
  const destino = join(carpeta, 'copias')
  await migrar({ db, destino, escribir: true, fecha: '2026-12-09', log: () => {} })
  assert.deepEqual(readdirSync(destino).sort(), [
    'always_creating-artists-2026-12-09.json',
    'always_creating-newslettersubscribers-2026-12-09.json',
  ])
  const suscriptores = join(destino, 'always_creating-newslettersubscribers-2026-12-09.json')
  assert.equal(JSON.parse(readFileSync(suscriptores, 'utf8')).length, 2)
  assert.equal(statSync(suscriptores).mode & 0o777, 0o600)
  assert.deepEqual(db.eventos.filter((e) => e.startsWith('drop:')), ['drop:artists', 'drop:newslettersubscribers'])
  const primerDrop = db.eventos.findIndex((e) => e.startsWith('drop:'))
  assert.ok(db.eventos.slice(primerDrop).every((e) => !e.startsWith('find:')), 'todos los find van antes del primer drop')
  assert.ok(db.eventos.includes('updateMany:contactmessages'))
})

test('si un volcado falla no se borra ninguna colección', async () => {
  const db = dbFalsa({ falloEn: 'newslettersubscribers' })
  await assert.rejects(migrar({ db, destino: join(carpeta, 'copias'), escribir: true, log: () => {} }))
  assert.ok(!db.eventos.some((e) => e.startsWith('drop:')), db.eventos.join())
})

test('es idempotente: sin las colecciones no borra nada', async () => {
  const db = dbFalsa({ colecciones: ['contactmessages'] })
  await migrar({ db, destino: join(carpeta, 'c'), escribir: true, log: () => {} })
  assert.ok(!db.eventos.some((e) => e.startsWith('drop:')))
})

test('la carpeta de copia por defecto está en .gitignore', () => {
  const ignore = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split('\n')
  assert.ok(ignore.includes(`/${DESTINO_POR_DEFECTO}/`))
})

test('un volcado que ya existía con 0644 queda en 0600 al sobrescribirlo', async () => {
  const db = dbFalsa()
  const destino = join(carpeta, 'previo')
  mkdirSync(destino, { recursive: true })
  const previo = join(destino, 'always_creating-newslettersubscribers-2026-12-09.json')
  writeFileSync(previo, 'viejo')
  chmodSync(previo, 0o644)
  assert.equal(statSync(previo).mode & 0o777, 0o644)
  await migrar({ db, destino, escribir: true, fecha: '2026-12-09', log: () => {} })
  assert.equal(statSync(previo).mode & 0o777, 0o600)
  assert.equal(JSON.parse(readFileSync(previo, 'utf8')).length, 2)
})

test('el volcado final queda en 0600 y no sobrevive ningún temporal', async () => {
  const db = dbFalsa()
  const destino = join(carpeta, 'nuevo')
  await migrar({ db, destino, escribir: true, fecha: '2026-12-09', log: () => {} })
  const ficheros = readdirSync(destino).sort()
  assert.deepEqual(ficheros, [
    'always_creating-artists-2026-12-09.json',
    'always_creating-newslettersubscribers-2026-12-09.json',
  ])
  for (const f of ficheros) assert.equal(statSync(join(destino, f)).mode & 0o777, 0o600)
})

test('un temporal que dejó una ejecución interrumpida no impide el volcado ni sobrevive', async () => {
  const db = dbFalsa()
  const destino = join(carpeta, 'viejo')
  mkdirSync(destino, { recursive: true })
  const obsoleto = join(destino, `.always_creating-artists-2026-12-09.json.${process.pid}.tmp`)
  writeFileSync(obsoleto, 'restos')
  await migrar({ db, destino, escribir: true, fecha: '2026-12-09', log: () => {} })
  assert.ok(!existsSync(obsoleto))
  assert.equal(readdirSync(destino).filter((f) => f.endsWith('.tmp')).length, 0)
  assert.equal(JSON.parse(readFileSync(join(destino, 'always_creating-artists-2026-12-09.json'), 'utf8')).length, 1)
})
