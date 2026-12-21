// Todas las rutas del servidor (/api). Cada tema vive en su propio archivo
// de esta carpeta; aqui solo se juntan, en este orden.
import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { soloLoVisible } from '../services/visibilidad';
import { router as entrada } from './entrada';
import { router as admin } from './admin';
import { router as whatsapp } from './whatsapp';
import { router as usuarios } from './usuarios';
import { router as gastos } from './gastos';
import { router as mantenimiento } from './mantenimiento';
import { router as depositos } from './depositos';
import { router as tarjetaCredito } from './tarjetaCredito';
import { router as reportes } from './reportes';
import { router as catalogo } from './catalogo';
import { router as proveedores } from './proveedores';
import { router as ventas } from './ventas';
import { router as compras } from './compras';
import { router as correcciones } from './correcciones';
import { router as inventario } from './inventario';
import { router as corte } from './corte';
import { router as clientes } from './clientes';
import { router as prospectos } from './prospectos';
import { router as pendientes } from './pendientes';
import { router as push } from './push';
import { router as cartera } from './cartera';
import { router as autorizaciones } from './autorizaciones';
import { router as pedidos } from './pedidos';
import { router as faceId } from './faceId';

export const router = Router();

// Unicas rutas publicas: entrar (PIN o Face ID).
router.use(entrada);

// A partir de aqui, TODAS las rutas exigen un token de sesion valido.
// Antes no habia ningun middleware: cualquiera podia llamar cualquier
// endpoint (incluido cambiar permisos o el PIN de otro usuario) sin
// autenticarse.
router.use(requireAuth);

// Lo que puede ver cada quien: toda respuesta pasa por Visibilidad antes de
// salir, y se le quitan los costos, la utilidad o el banco si quien pregunta
// no tiene permiso. Va aqui para que ninguna ruta se lo pueda saltar.
router.use(soloLoVisible);

router.use(autorizaciones);
router.use(admin);
router.use(whatsapp);
router.use(usuarios);
router.use(gastos);
router.use(mantenimiento);
router.use(depositos);
router.use(tarjetaCredito);
router.use(reportes);
router.use(catalogo);
router.use(proveedores);
router.use(ventas);
router.use(compras);
router.use(correcciones);
router.use(inventario);
router.use(corte);
router.use(clientes);
router.use(prospectos);
router.use(pendientes);
router.use(push);
router.use(cartera);
router.use(pedidos);
router.use(faceId);
