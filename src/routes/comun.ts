// Piezas que comparten varios archivos de rutas.
import multer from 'multer';

// Fotos de comprobantes (gastos, depositos, compras, pagos de clientes).
export const subidaComprobante = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
