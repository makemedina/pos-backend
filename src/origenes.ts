// Origenes (dominios del frontend) que pueden hablar con esta API. Los usan
// CORS y Face ID (WebAuthn).
//
// ALLOWED_ORIGINS (opcional, separado por comas) permite agregar el
// dominio de una sucursal nueva sin tener que tocar este archivo -- cada
// sucursal corre su propio backend con su propia base de datos, y cada
// uno se configura con sus propios origenes permitidos en Railway.
//
// Es una funcion y no una constante para que se lea process.env cuando ya
// se cargo dotenv (los imports se ejecutan antes que dotenv.config()).
export function origenesPermitidos(): string[] {
  return process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim())
    : ['https://pos-frontend-258.pages.dev', 'https://ventas.mrcarnes.com', 'http://localhost:5173'];
}
