// Entrega del mensaje ya confirmado: la copia para quien escribió y el aviso al dueño.
// Vive fuera de route.js para poder probar que un envío rechazado se detecta como fallo
// y no como éxito. El remitente se inyecta: así la prueba no toca Resend.
import { contactConfirmationEmail, contactNotificationEmail } from '../../../../lib/emails.js';
import { getExperiment } from '../../../../lib/experiments.js';

export function construirCorreos({ doc, siteUrl, destinatarioAviso }) {
  const about = getExperiment(doc.about)?.title || null;
  const nombre = String(doc.name).replace(/[\r\n]+/g, ' ');
  const tipo = doc.kind === 'comment' ? 'Tu comentario' : 'Tu idea';

  return [
    {
      to: doc.email,
      subject: `${tipo} ha llegado, always creating`,
      html: contactConfirmationEmail({
        name: doc.name,
        kind: doc.kind,
        about,
        message: doc.message,
        siteUrl,
      }),
    },
    {
      to: destinatarioAviso,
      replyTo: doc.email,
      subject: `${doc.kind === 'comment' ? 'Comentario' : 'Idea'} de ${nombre}${about ? `, sobre ${about}` : ''}`,
      html: contactNotificationEmail({
        name: doc.name,
        email: doc.email,
        message: doc.message,
        kind: doc.kind,
        about,
        siteUrl,
      }),
    },
  ];
}

// Cada correo tiene su marca en el mensaje: así un reintento solo envía el que falta.
// El orden es el de construirCorreos: primero la copia para quien escribió, luego el aviso.
const CORREOS = [
  { campo: 'copiaEnviadaEn', destinatario: 'copia' },
  { campo: 'avisoEnviadoEn', destinatario: 'aviso' },
];

// Clave de idempotencia estable por mensaje y destinatario. Resend no repite un envío que
// llega con la misma clave dentro de su ventana (24 horas según su documentación; no es algo
// que se pueda comprobar en este repo). Pasada la ventana, un reenvío sí duplicaría.
export function claveIdempotencia(doc, destinatario) {
  return `confirmacion-${doc._id}-${destinatario}`;
}

// Solo cuenta como entregado si los dos envíos responden ok (o ya constaban como enviados por
// un intento anterior). sendEmail no lanza cuando Resend rechaza, así que mirar el resultado
// es la única forma de saberlo. `marcar(campo)` apunta en el mensaje que ese correo salió; el
// llamador decide si todavía tiene derecho a escribir. Un fallo al marcar no invalida un
// correo que salió: peor es perder la entrega que repetir un correo con la misma clave.
export async function entregarConfirmacion({ doc, siteUrl, destinatarioAviso, enviar, marcar }) {
  const pedidos = construirCorreos({ doc, siteUrl, destinatarioAviso });
  const resultados = await Promise.allSettled(
    pedidos.map(async (pedido, i) => {
      const { campo, destinatario } = CORREOS[i];
      if (doc[campo]) return true;
      const respuesta = await enviar(pedido, { idempotencyKey: claveIdempotencia(doc, destinatario) });
      if (respuesta?.ok !== true) return false;
      try {
        await marcar?.(campo);
      } catch (err) {
        console.error('No se pudo marcar un envío:', err.name);
      }
      return true;
    }),
  );
  return resultados.every((resultado) => resultado.status === 'fulfilled' && resultado.value === true);
}
