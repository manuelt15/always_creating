import mongoose from 'mongoose'

const ContactMessageSchema = new mongoose.Schema({
  name:        { type: String, required: true },
  email:       { type: String, required: true },
  message:     { type: String, required: true },
  kind:        { type: String, enum: ['idea', 'comment'], default: 'idea' },
  about:       { type: String, default: null },
  token:       { type: String, required: true, index: true },
  confirmado:  { type: Boolean, default: false },
  confirmadoEn:{ type: Date, default: null },
  createdAt:   { type: Date, default: Date.now },
  vencimiento: { type: Date, default: null },
})

// Conservación de 12 meses desde la recepción. El índice TTL borra los vencidos,
// con hasta 60 segundos de retraso y sin garantía de orden.
ContactMessageSchema.index({ vencimiento: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.ContactMessage ||
  mongoose.model('ContactMessage', ContactMessageSchema)
