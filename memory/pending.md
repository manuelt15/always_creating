# Pendiente

## ⏳ Abierto

- **Auditoría técnica 2026-12-04:** cerrados los hallazgos `004` a `009` en `bc5e11f`
  (límites de tasa, logs sin datos, origen fail-closed, validación y `.gitignore`).
  Verificado con `npm test` (122/122), build correcto y mutaciones 45/45 (0 supervivientes).
  Quedan abiertos `002` (aviso de datos y página de privacidad) y `003` (caducidad).

- **Firma de los commits.** Desde el 2026-11-24 este repo commitea con el `noreply`
  (`manuelt15 <195821676+manuelt15@users.noreply.github.com>`), que es lo que toca en un repo
  público. El historial anterior viene mezclado: 13 commits con el Gmail y 7 con el `noreply`.
  Manuel dijo «luego lo vemos»: decidir si se queda así o se reescribe el historial.
- **E/004 Controlador de hogar:** el siguiente paso es poner un aparato de verdad detrás de un
  control, para ver si el modelo de estado aguanta cuando la red falla o el aparato no responde.
- **Actualizar el prototipo dentro de la web** es manual: `npx vite build --base=/prototipos/hermes-controller/`
  en `~/Developer/hermes-controller` y copiar `dist/*` a `public/prototipos/hermes-controller/`.
- **Revisión RGPD del texto de privacidad** con `seguridad-rgpd`. La web ya está publicada, así que va
  con prioridad.
- **Conservación de los mensajes de contacto, a medias** (2026-11-30). El plazo ya está decidido: **12
  meses** desde que llega el mensaje. El código está hecho y desplegado (`fbe1af8`):
  `lib/conservacion-mensajes.js`, campo `vencimiento` en el modelo e índice TTL declarado. **Falta
  ejecutarlo contra la base**, en este orden, y no se ha hecho ninguno de los dos pasos:
  1. **Crear el índice de caducidad** en la colección `contactmessages`. Hoy solo existen `_id_` y
     `token_1`, así que no caduca nada, ni siquiera los mensajes nuevos. Mongoose lo creará cuando
     alguien pase por la ruta de contacto, o se crea a mano.
  2. **Rellenar `vencimiento` en los 11 mensajes existentes** (aquí decía 9: son 11, el más antiguo del
     2026-05-10). Sin ese campo el índice no los tocará nunca, porque Mongo solo borra lo que tiene
     fecha en el campo indexado.

  Con las dos cosas, el más antiguo caería en 2027-05-10; hoy no se borra ninguno. Decisión de Manuel el
  2026-11-30: queda anotado y se hace cuando se vuelva a tocar este repo.
- **`FROM_EMAIL` en local** sigue siendo `onboarding@resend.dev` (solo entrega al dueño de la cuenta de
  Resend). Manuel lo quiere cambiar él tras sus pruebas; en Vercel no se ha comprobado el valor, solo
  que los correos le llegan en la preview.
- **E/002 Retratos de un bit**: el texto lo escribió Claude como ejemplo; Manuel lo sustituirá.
- **E/003 DESIGNERS** (desde el 2026-11-16): el "qué aprendí" lo redactó Claude como borrador; Manuel
  lo revisa. Errata en el cartel claro: "La forma como **leguaje**" en
  `public/lab/designers/sora-k.jpg`. La corrige Manuel reexportando de Figma (venía del portafolio).
