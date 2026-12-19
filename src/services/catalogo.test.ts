import { describe, it, expect } from 'vitest';
import { validarVarianteNueva, VarianteInvalidaError } from './catalogo.service';

describe('validarVarianteNueva', () => {
  it('recorta textos y redondea el precio a centavos', () => {
    expect(validarVarianteNueva('  Pierna ', ' Norson ', '99.999')).toEqual({
      nombreProducto: 'Pierna',
      marca: 'Norson',
      precioVenta: 100,
    });
  });
  it('acepta precio cero', () => {
    expect(validarVarianteNueva('A', 'B', 0).precioVenta).toBe(0);
  });
  it.each([
    ['nombre vacio', ['  ', 'M', 10], 'Falta el nombre del producto.'],
    ['nombre no texto', [5, 'M', 10], 'Falta el nombre del producto.'],
    ['marca vacia', ['P', '', 10], 'Falta la marca.'],
    ['precio negativo', ['P', 'M', -1], 'El precio debe ser cero o mayor.'],
    ['precio faltante', ['P', 'M', undefined], 'El precio debe ser cero o mayor.'],
    ['precio vacio', ['P', 'M', ''], 'El precio debe ser cero o mayor.'],
    ['precio no numerico', ['P', 'M', 'abc'], 'El precio debe ser cero o mayor.'],
  ])('rechaza %s', (_n, [p, m, pr], msg) => {
    expect(() => validarVarianteNueva(p, m, pr)).toThrow(VarianteInvalidaError);
    expect(() => validarVarianteNueva(p, m, pr)).toThrow(msg as string);
  });
});
