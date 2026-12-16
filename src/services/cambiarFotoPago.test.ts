import { describe, expect, it } from 'vitest';
import { motivoNoSePuedeCambiarFoto } from './cartera.service';

const base = { cancelado: false, metodoPago: 'transferencia', fotoComprobanteKey: 'comprobantes-pagos/a.jpg' };

describe('motivoNoSePuedeCambiarFoto', () => {
  it('cancelado: no se puede', () => {
    expect(motivoNoSePuedeCambiarFoto({ ...base, cancelado: true })).toMatch(/cancelado/);
  });
  it('no transferencia: no se puede', () => {
    expect(motivoNoSePuedeCambiarFoto({ ...base, metodoPago: 'efectivo' })).toMatch(/transferencia/);
  });
  it('sin foto: manda a Agregar foto', () => {
    expect(motivoNoSePuedeCambiarFoto({ ...base, fotoComprobanteKey: null })).toMatch(/Agregar foto/);
  });
  it('transferencia vigente con foto: se puede', () => {
    expect(motivoNoSePuedeCambiarFoto(base)).toBeNull();
  });
});
