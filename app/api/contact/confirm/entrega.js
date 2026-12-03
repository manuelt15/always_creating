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

// Solo cuenta como entregado si los dos envíos responden ok. sendEmail no lanza cuando
// Resend rechaza, así que mirar el resultado es la única forma de saberlo.
export async function entregarConfirmacion({ doc, siteUrl, destinatarioAviso, enviar }) {
  const resultados = await Promise.allSettled(
    construirCorreos({ doc, siteUrl, destinatarioAviso }).map((pedido) => enviar(pedido)),
  );
  return resultados.every((resultado) => resultado.status === 'fulfilled' && resultado.value?.ok === true);
}
