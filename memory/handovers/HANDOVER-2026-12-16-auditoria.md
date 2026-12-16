# Cierre 2026-12-16: auditoría del día, siete hallazgos en producción

## Qué se hizo

La auditoría diaria (miércoles, commit auditado `ef83dbf`) dejó 7 hallazgos: 1 ALTA, 3 MEDIA, 3 BAJA.
El cron arregló dos (001 y 003) y dejó cinco sin intentar. Manuel pidió cerrarlos todos el mismo día.

| Id | Sev. | Qué se arregló | Commits |
|---|---|---|---|
| 001 | ALTA | `scripts/conservacion-mensajes.mjs --aplicar` no crea el índice TTL si hay vencidos guardados que la simulación no contó | `c05de0e` |
| 002 | MEDIA | Confirmar ya no pierde el mensaje si el proceso se corta: reclamo con plazo de 5 min (`ESPERA_RECLAMO_MS`), solo el dueño del reclamo escribe, marca por correo (`copiaEnviadaEn`, `avisoEnviadoEn`) y clave de idempotencia de Resend | `7f01618`, `9bc102c` |
| 003 | MEDIA | `lib/mongodb.js` limpia la promesa de conexión rechazada y la siguiente llamada reintenta | `db785d9` |
| 004 | MEDIA | Solo `/prototipos/...` admite marco del propio sitio (SAMEORIGIN, `frame-ancestors 'self'`); el resto sigue en DENY. `experimental.caseSensitiveRoutes` en `next.config.mjs` | `bf636ff`, `2babd68` |
| 005 | BAJA | README «Datos y correo» con el flujo real | `8e87741`, `c52ea31`, `433f124` |
| 006 | BAJA | `filtroToken` busca solo por `tokenHash` | `2e4cdaf` |
| 007 | BAJA | Tope de 5 envíos por IP dentro de la ventana global de 40/h, anclado a esa ventana; sin IP fiable solo cuenta el global | `39179f4`, `c37b24a`, `097585e` |

Cuatro campos nuevos y opcionales en `lib/models/ContactMessage.js`, sin migración.

## Cómo se verificó

- Tres rondas de CISO (gpt-6.2-sol): 4, 2 y 0 bloqueos. APTO final sobre `a28bf78`
  (`~/.hermes/audit/security/always_creating/gate-a28bf78.md`). Calidad APTO en las tres rondas, con
  tests propios añadidos (`c4c7428`, `5c48cdc`, `73822c9`, `536646e`, `383d13d`, `222d82f`).
- Sobre `222d82f`, con `npm ci` del lock (Next 16.4.6, Mongoose 9.13.1): `npm test` exit 0, 246 pass
  (base 197); build exit 0; `npm run mutaciones` exit 0, 114/114 muertos.
- Mutante global: con `lib`, `app`, `next.config.mjs` y el script de `ef83dbf`, los 5 ficheros de test
  nuevos dan exit 1.
- Push `ef83dbf..222d82f` a `main`; deployment de Production 8597246370 en `success` con sha `222d82f`.
- `curl -sI https://alwayscreating.es`: `/` y `/lab/hermes-controller` con DENY y `'none'`;
  `/prototipos/hermes-controller/index.html` con SAMEORIGIN y `'self'`.

## Qué queda

- **`/PROTOTIPOS/` en mayúsculas en Vercel** devuelve 404 con SAMEORIGIN y `'self'`: el edge de Vercel no
  respeta `caseSensitiveRoutes` (en `next start` local da DENY). Solo mismo origen. Registrado como
  `always_creating-2026-12-16-008` (BAJA).
- **Test intermitente** `tests/rate-limit.test.js:79` (ventana de 1 ms con `setTimeout(5)` real): bajo
  carga falla y puede tumbar el arnés de mutaciones. Encargo aparte.
- **`node_modules` del checkout** sigue en Next 16.2.6 y Mongoose 9.6.2, por detrás del lock: `npm ci`.

## Decisiones de Manuel (en `~/.hermes/memory/decisiones.md`)

- Se acepta el «ya usado» durante una entrega en curso (no hay doble envío).
- Se acepta el duplicado de un correo si falla su marca y el reintento llega pasadas las 24 h de Resend.
- Se acepta que el script de conservación no es atómico entre recuento e índice; solo lo ejecuta él.

## Trampas

- El `node_modules` del checkout no era el del lock y la primera ronda se probó con Next 16.2.6. Para
  las tandas: comprobar versiones antes de clonar, o `npm ci` en el worktree.
- Los arreglos de la ronda 1 dejaban mutantes del arnés en «NO APLICA»: `npm run mutaciones` va en el
  criterio de cada carril, no solo `npm test`.
