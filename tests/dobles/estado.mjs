// Estado compartido por los dobles de mongoose, el modelo y Resend.
// Cada fichero de prueba lo reinicia antes de cada caso. Vive en un módulo para que
// las rutas (que importan los dobles) y la prueba vean exactamente el mismo objeto.
export const estado = {
  // mongoose
  conectado: false,
  // colecciones en memoria (nombre -> Map de _id a documento), índices creados y fallo a inyectar
  colecciones: new Map(),
  indices: [],
  falloMongo: null,
  falloIndice: null,
  intentosIndice: 0,
  // modelo ContactMessage
  doc: null,
  confirmado: null,
  creados: [],
  falloCreate: null,
  falloFindOne: null,
  despuesDeFindOne: null,
  // Se llama tras un findOneAndUpdate que casó: sirve para hacer que la base «tarde».
  trasActualizarAtomico: null,
  // Se llama al empezar cada findOneAndUpdate de la colección de límites (filtro, cambio): sirve
  // para mover el reloj entre dos operaciones de una misma petición.
  antesDeContar: null,
  modeloVivo: false,
  consultas: [],
  actualizaciones: [],
  actualizacionesAtomica: [],
  borrados: [],
  // Resend
  envios: [],
  // segundo argumento de cada sendEmail (la clave de idempotencia), en el mismo orden que envios
  enviosOpciones: [],
  // si devuelve true, el updateOne de esa llamada lanza
  falloActualizacion: null,
  respuestaEnvio: async () => ({ ok: true, id: 'doble' }),
  // SDK de Resend (para probar lib/resend.js)
  respuestaSdk: { data: { id: 'sdk' }, error: null },
  sdkLlamadas: [],
  sdkOpciones: [],
  sdkLanza: null,
  // entregarConfirmacion (ruta de confirmación)
  entregas: [],
  entregaResultado: true,
  // Si está, decide la entrega (puede lanzar o no resolver nunca): simula un corte.
  entregaComportamiento: null,
}

export function reiniciar() {
  estado.conectado = false
  estado.colecciones = new Map()
  estado.indices = []
  estado.falloMongo = null
  estado.falloIndice = null
  estado.intentosIndice = 0
  estado.doc = null
  estado.confirmado = null
  estado.creados = []
  estado.falloCreate = null
  estado.falloFindOne = null
  estado.despuesDeFindOne = null
  estado.trasActualizarAtomico = null
  estado.antesDeContar = null
  estado.modeloVivo = false
  estado.entregaComportamiento = null
  estado.consultas = []
  estado.actualizaciones = []
  estado.actualizacionesAtomica = []
  estado.borrados = []
  estado.envios = []
  estado.enviosOpciones = []
  estado.falloActualizacion = null
  estado.respuestaEnvio = async () => ({ ok: true, id: 'doble' })
  estado.respuestaSdk = { data: { id: 'sdk' }, error: null }
  estado.sdkLlamadas = []
  estado.sdkOpciones = []
  estado.sdkLanza = null
  estado.entregas = []
  estado.entregaResultado = true
}

export default estado
