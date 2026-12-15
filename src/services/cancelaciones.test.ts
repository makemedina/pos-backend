import { describe, expect, it } from 'vitest';
import { CancelacionRequiereAutorizacionError, esMismoDia, motivoParaPedirPin } from './cancelaciones';

const ahora = new Date(2026, 11, 15, 18, 30);
const hoyTemprano = new Date(2026, 11, 15, 8, 0);
const ayerTarde = new Date(2026, 11, 14, 23, 59);

describe('motivoParaPedirPin', () => {
  it('de hoy con el corte abierto: libre', () => {
    expect(motivoParaPedirPin([hoyTemprano], ahora, false)).toBeNull();
  });
  it('de un dia anterior: pide PIN', () => {
    expect(motivoParaPedirPin([ayerTarde], ahora, false)).toBe('dia_anterior');
  });
  it('corte guardado con el banco pendiente cuenta como abierto: libre', () => {
    // autorizarCancelacion pasa !!corte.completadoEn; guardado sin completar = false
    expect(motivoParaPedirPin([hoyTemprano], ahora, false)).toBeNull();
  });

  it('de hoy pero con el corte de hoy cerrado: pide PIN', () => {
    expect(motivoParaPedirPin([hoyTemprano], ahora, true)).toBe('corte_cerrado');
  });
  it('un grupo con un solo pago de ayer: pide PIN por dia anterior', () => {
    expect(motivoParaPedirPin([hoyTemprano, ayerTarde], ahora, true)).toBe('dia_anterior');
  });
});

describe('esMismoDia', () => {
  it('compara el dia local, no la hora', () => {
    expect(esMismoDia(new Date(2026, 11, 15, 0, 0), new Date(2026, 11, 15, 23, 59))).toBe(true);
    expect(esMismoDia(new Date(2026, 11, 14, 23, 59), new Date(2026, 11, 15, 0, 0))).toBe(false);
  });
});

describe('CancelacionRequiereAutorizacionError', () => {
  it('el mensaje dice por que se pide el PIN', () => {
    expect(new CancelacionRequiereAutorizacionError('corte_cerrado').message).toMatch(/corte de hoy ya se cerró/);
    expect(new CancelacionRequiereAutorizacionError('pin_invalido').message).toMatch(/no son válidos/);
  });
});
