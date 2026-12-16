import mongoose from 'mongoose'

const ContactMessageSchema = new mongoose.Schema({
  name:        { type: String, required: true },
  email:       { type: String, required: true },
  message:     { type: String, required: true },
  kind:        { type: String, enum: ['idea', 'comment'], default: 'idea' },
  about:       { type: String, default: null },
  // Solo se guarda el sha256 del token. `token` (en claro) existe únicamente en los
  // mensajes anteriores al hash y se vacía al confirmarlos o con el script de conservación.
  tokenHash:   { type: String, required: true, index: true },
  token:       { type: String, default: null, index: true },
  confirmado:  { type: Boolean, default: false },
  confirmadoEn:{ type: Date, default: null },
  // Entrega del mensaje confirmado. Los confirmados anteriores a estos campos no los tienen y
  // se dan por entregados. entregaReclamadaEn: alguien empezó a entregar (caduca a los pocos
  // minutos); entregadoEn: los correos salieron. Confirmado + reclamo caducado + sin
  // entregadoEn = entrega cortada, el enlace puede reintentarla.
  entregaReclamadaEn: { type: Date, default: null },
  entregadoEn: { type: Date, default: null },
  // Cada correo de la entrega se marca al salir: un reintento solo envía el que falta.
  copiaEnviadaEn: { type: Date, default: null },
  avisoEnviadoEn: { type: Date, default: null },
  createdAt:   { type: Date, default: Date.now },
  vencimiento: { type: Date, default: null },
})

// Conservación: 7 días sin confirmar, 12 meses confirmado (desde la recepción).
// El índice TTL borra los vencidos,
// con hasta 60 segundos de retraso y sin garantía de orden.
ContactMessageSchema.index({ vencimiento: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.ContactMessage ||
  mongoose.model('ContactMessage', ContactMessageSchema)
