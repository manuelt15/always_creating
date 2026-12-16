# Pendiente

## ⏳ Abierto

- **Auditoría 2026-12-16 (anotado el 2026-12-16):** los siete hallazgos en producción en `222d82f`.
  Queda `always_creating-2026-12-16-008` (BAJA): en Vercel, `/PROTOTIPOS/` en mayúsculas recibe
  SAMEORIGIN porque el edge no respeta `experimental.caseSensitiveRoutes`. Solo mismo origen.
- **Test intermitente** `tests/rate-limit.test.js:79` (ventana de 1 ms con `setTimeout(5)` real): bajo
  carga falla y tumba `npm run mutaciones`. Pasarlo a reloj simulado.
- **`node_modules` local desfasado:** Next 16.2.6 y Mongoose 9.6.2 frente al lock (16.4.6 y 9.13.1).
  `npm ci` antes de la próxima sesión.
- **Script de conservación:** publicar el arreglo del 001 no lo ejecuta. Lanzarlo con `--aplicar` es
  decisión de Manuel, con el riesgo aceptado de que recuento e índice no son atómicos.

- **Revisar el icono en Vercel en el próximo despliegue (anotado el 2026-12-05).** El panel de
  Vercel mostraba el triángulo por defecto aunque la web sirve su icono. Sospecha: el
  `app/favicon.ico` de 410 bytes llevaba los PNG comprimidos dentro y el lector de Vercel no lo
  entendía. En `d78f157` se sustituyó por uno clásico (DIB, 16/32/48 px) con el mismo dibujo.
  Cada fila de Deployments guarda el icono de su despliegue: **al desplegar, mirar que la fila
  nueva salga con el icono azul.** Si sigue el triángulo, la hipótesis era mala.
- **Auditoría técnica 2026-12-04:** cerrados los nueve hallazgos. `002` y `004` a `009` en
  `bc5e11f`, `a626a0f` y `9119e11`; `003` verificado contra Atlas el mismo día: los 11
  mensajes tienen `vencimiento` a 365 días y el índice `vencimiento_1` existe con
  `expireAfterSeconds: 0`. Verificado con `npm test` (122/122), build correcto y
  mutaciones 45/45 (0 supervivientes).

- **Firma de los commits.** Desde el 2026-11-24 este repo commitea con el `noreply`
  (`manuelt15 <195821676+manuelt15@users.noreply.github.com>`), que es lo que toca en un repo
  público. El historial anterior viene mezclado: 13 commits con el Gmail y 7 con el `noreply`.
  Manuel dijo «luego lo vemos»: decidir si se queda así o se reescribe el historial.
- **E/004 Controlador de hogar:** el siguiente paso es poner un aparato de verdad detrás de un
  control, para ver si el modelo de estado aguanta cuando la red falla o el aparato no responde.
- **Actualizar el prototipo dentro de la web** es manual: `npx vite build --base=/prototipos/hermes-controller/`
  en `~/Developer/hermes-controller` y copiar `dist/*` a `public/prototipos/hermes-controller/`.
- **`FROM_EMAIL` en local** sigue siendo `onboarding@resend.dev` (solo entrega al dueño de la cuenta de
  Resend). Manuel lo quiere cambiar él tras sus pruebas; en Vercel no se ha comprobado el valor, solo
  que los correos le llegan en la preview.
- **E/002 Retratos de un bit**: el texto lo escribió Claude como ejemplo; Manuel lo sustituirá.
- **E/003 DESIGNERS** (desde el 2026-11-16): el "qué aprendí" lo redactó Claude como borrador; Manuel
  lo revisa. Errata en el cartel claro: "La forma como **leguaje**" en
  `public/lab/designers/sora-k.jpg`. La corrige Manuel reexportando de Figma (venía del portafolio).
