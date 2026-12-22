import { describe, it, expect } from 'vitest';
import { validarKilometrajeGasto, KilometrajeGastoError } from './gastos.service';

const codigo = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as KilometrajeGastoError).code;
  }
};

describe('validarKilometrajeGasto (gasolina)', () => {
  it('gasolina sin kilometraje: error', () => {
    expect(codigo(() => validarKilometrajeGasto(true, undefined, 'foto.jpg'))).toBe('KILOMETRAJE_REQUERIDO');
    expect(codigo(() => validarKilometrajeGasto(true, '', 'foto.jpg'))).toBe('KILOMETRAJE_REQUERIDO');
  });

  it('gasolina sin foto del odometro: error', () => {
    expect(codigo(() => validarKilometrajeGasto(true, '45210', null))).toBe('FOTO_KILOMETRAJE_REQUERIDA');
  });

  it('gasolina con km entero y foto: regresa el numero', () => {
    expect(validarKilometrajeGasto(true, '45210', 'k.jpg')).toBe(45210);
    expect(validarKilometrajeGasto(true, 45210, 'k.jpg')).toBe(45210);
  });

  it('kilometraje invalido: error', () => {
    expect(codigo(() => validarKilometrajeGasto(true, '12.5', 'k.jpg'))).toBe('KILOMETRAJE_INVALIDO');
    expect(codigo(() => validarKilometrajeGasto(false, '-4', null))).toBe('KILOMETRAJE_INVALIDO');
  });

  it('otra subcategoria sin kilometraje: no pasa nada', () => {
    expect(validarKilometrajeGasto(false, undefined, null)).toBeNull();
  });

  it('vehiculo sin odometro: no pide kilometraje ni foto, y lo ignora si llega', () => {
    expect(validarKilometrajeGasto(true, undefined, null, true)).toBeNull();
    expect(validarKilometrajeGasto(true, '45210', null, true)).toBeNull();
  });
});
