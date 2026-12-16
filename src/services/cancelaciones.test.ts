import { describe, expect, it } from 'vitest';
import { describirCancelacion, esMismoDia, motivoParaPedirPin } from './cancelaciones';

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

describe('describirCancelacion', () => {
  it('quien aprueba lee que se cancela, de que dia, por cuanto y por que pide permiso', () => {
    const texto = describirCancelacion({ objeto: 'nota', id: 'v1', monto: 1234.5, fecha: ayerTarde }, 'dia_anterior');
    expect(texto).toMatch(/^Cancelar nota del 14 dic/);
    expect(texto).toMatch(/1,234\.50/);
    expect(texto).toMatch(/día anterior/);
    expect(describirCancelacion({ objeto: 'gasto', id: 'g1', monto: 10, fecha: hoyTemprano }, 'corte_cerrado')).toMatch(/corte de hoy ya se cerró/);
  });
});
