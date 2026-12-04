# Cierre 2026-12-04: auditoría del día, límites y privacidad

Sesión de cierre de los nueve hallazgos de la auditoría de seguridad del 2026-12-04 en
`always_creating`, más la publicación de la política de privacidad.

## Qué se hizo

- **Registro de auditoría corregido.** El hallazgo `always_creating-2026-12-04-001` era un
  duplicado del `2026-11-27-011`: la pasada de las 05:46 leyó el árbol anterior y el arreglo
  `eab3da4` entró a las 09:01. Quedó como `arreglado` y apuntando al 011.
- **Cron one-shot borrado.** El job `77a2d0f5c558` (cerrar el GET) ya había corrido y se
  eliminó. Quedan cinco crons.
- **Tanda técnica (004 a 009)**, en `bc5e11f` y `a626a0f`:
  - la clave de IP usa `x-real-ip` o el último salto de `X-Forwarded-For`, no el primero;
  - la purga respeta la ventana de cada cubo y el Map tiene cota real de 5.000 claves;
  - el POST de confirmación limita por IP (10/10 min) y por token (5/hora) antes de Mongo;
  - los logs solo guardan el nombre del error, nunca el mensaje de Resend o Mongo;
  - un helper único resuelve el origen y falla cerrado en producción sin
    `NEXT_PUBLIC_SITE_URL`;
  - la validación quita invisibles y el correo se guarda normalizado;
  - `.gitignore` cubre `.env*` salvo `.env.example`.
- **Privacidad (002)**, en `9119e11`: nueva página `/privacidad` con responsable, finalidad,
  base jurídica, encargados (Resend y Atlas en la UE), plazo de 12 meses, derechos y cookies.
  El aviso del formulario ya no dice que los datos no se comparten con nadie.
- **Caducidad (003), verificada.** En Atlas, `alwayscreating.contactmessages` tiene 11
  documentos, todos con `vencimiento` a 365 días, y el índice `vencimiento_1` con
  `expireAfterSeconds: 0`. El pendiente que decía que faltaban los dos pasos estaba
  desactualizado.
- **La simulación del script ya no escribe.** La conexión de `scripts/conservacion-mensajes.mjs`
  lleva `autoIndex: false`; antes Mongoose podía crear el índice al conectar. En `18d82c5`.

## SHAs y despliegues

- `eab3da4` GET deja de confirmar, POST confirma.
- `bc5e11f` tanda técnica 004 a 008 con sus tests.
- `a626a0f` `.gitignore`.
- `9119e11` página de privacidad y aviso.
- `18d82c5` `autoIndex: false` en la simulación.
- Despliegues: `8282008550` (06fdf36), `8282140793` (9119e11) y `8282270239` (18d82c5), los
  tres en `success`.

## Cómo se verificó

- `npm test`: 122 casos, 122 pasan, exit 0 (antes 106).
- `npm run build` con `RESEND_API_KEY=re_dummy` y la URI local: exit 0, `/privacidad`
  prerenderizada.
- `npm run mutaciones`: 45 de 45 muertos, 0 supervivientes. Cuatro mutantes apuntaban a
  variables renombradas y se reajustaron.
- Producción: home 200, `/privacidad` 200, `/confirmacion?estado=limite` sirve el estado nuevo.
- Atlas: consultas de solo lectura de conteo, fechas e índices, sin datos personales.

## Qué queda pendiente y de quién depende

- **Discord como canal** (padre, pedido el 03/12). Sin empezar.
- **`FROM_EMAIL` en local** sigue en `onboarding@resend.dev`; lo cambia Manuel.
- **Firma de los commits del historial antiguo**: 13 con Gmail y 7 con noreply. Decidir si se
  reescribe, con el OK de Manuel.
- **E/004**: poner un aparato real detrás de un control.
- **Actualizar el prototipo de hermes-controller en la web** es manual (build y copia).
- **NIF y dirección completa** en privacidad: opcionales, se añaden si Manuel los quiere.
- **Textos de E/002 y E/003**: revisión de Manuel.

## Trampas encontradas

- El subagente `cto` no pudo verificar nada: su lanzador aislado falla con
  `RLIMIT_AS: current limit exceeds maximum limit` y el ajuste necesita un canal de
  aprobación que no tiene. La tanda se hizo desde el padre.
- La auditoría de la mañana y el arreglo de las 09:01 se cruzaron. Un hallazgo puede estar
  resuelto en el árbol y seguir `abierto` en el registro. Comprobar commit y fecha antes de
  creérselo.
- `ContactMessage.find` en una conexión normal de Mongoose puede crear el índice TTL aunque
  el script sea de simulación. Cualquier script de lectura necesita `autoIndex: false`.
