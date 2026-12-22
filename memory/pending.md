# Pendiente

## ⏳ Abierto

- **Auditoría 2026-12-16:** los siete hallazgos y el `008` en producción. El `008` (mayúsculas de
  `/PROTOTIPOS` en Vercel) se cerró con `proxy.js` en `b330f55`, verificado con `curl -sI --path-as-is`
  en producción: variantes en 404 con DENY y `'none'`, la ruta literal en 200 con SAMEORIGIN.
  `experimental.caseSensitiveRoutes` sigue en `next.config.mjs` aunque Vercel no la respete.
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
- **E/005 Aqua**: probar en un iPhone y en Safari que el vídeo de la Terminal arranca y que la esfera sale al final
  (solo se ha visto en Chrome, en escritorio y móvil simulado). Fondo e iconos son de Apple: Manuel decidió el
  2026-12-22 dejarlos con la nota de homenaje.
- **Actualizar Aqua** es manual: copiar el HTML a `public/prototipos/aqua/index.html` y cambiar el `src` en base64
  del `<video>` por `terminal.mp4`. `tests/aqua.test.js` falla si se olvida.
- **`FROM_EMAIL` en local** sigue siendo `onboarding@resend.dev` (solo entrega al dueño de la cuenta de
  Resend). Manuel lo quiere cambiar él tras sus pruebas; en Vercel no se ha comprobado el valor, solo
  que los correos le llegan en la preview.
- **E/002 Retratos de un bit**: el texto lo escribió Claude como ejemplo; Manuel lo sustituirá.
- **E/003 DESIGNERS** (desde el 2026-11-16): el "qué aprendí" lo redactó Claude como borrador; Manuel
  lo revisa. Errata en el cartel claro: "La forma como **leguaje**" en
  `public/lab/designers/sora-k.jpg`. La corrige Manuel reexportando de Figma (venía del portafolio).
