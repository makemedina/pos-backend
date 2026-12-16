import { describe, it, expect } from 'vitest';
import {
  calcularServicio,
  calcularCalendario,
  claveAlerta,
  kilometrajeRequeridoPara,
  AVISO_KM,
} from './mantenimiento.service';

describe('calcularServicio', () => {
  it('sin historial: no es critico, marca el proximo multiplo del intervalo', () => {
    const s = calcularServicio('menor', 5000, 12300, null);
    expect(s.estado).toBe('sin_historial');
    expect(s.proximoKm).toBe(15000);
    expect(claveAlerta(s)).toBeNull();
  });

  it('al dia cuando faltan mas de 500 km', () => {
    const s = calcularServicio('menor', 5000, 12000, 10000); // proximo 15000
    expect(s.proximoKm).toBe(15000);
    expect(s.estado).toBe('al_dia');
    expect(claveAlerta(s)).toBeNull();
  });

  it('proximo exactamente a 500 km del servicio', () => {
    const s = calcularServicio('menor', 5000, 15000 - AVISO_KM, 10000);
    expect(s.estado).toBe('proximo');
    expect(s.restanteKm).toBe(AVISO_KM);
  });

  it('critico al llegar o pasar el kilometraje', () => {
    expect(calcularServicio('menor', 5000, 15000, 10000).estado).toBe('critico');
    const pasado = calcularServicio('menor', 5000, 15800, 10000);
    expect(pasado.estado).toBe('critico');
    expect(pasado.restanteKm).toBe(-800);
  });

  it('mayor usa intervalo de 15,000', () => {
    const s = calcularServicio('mayor', 15000, 20000, 15000);
    expect(s.proximoKm).toBe(30000);
    expect(s.estado).toBe('al_dia');
  });
});

describe('calcularCalendario', () => {
  it('un servicio mayor tambien cuenta como menor', () => {
    const cal = calcularCalendario(16000, 15000, 15000);
    expect(cal.menor.ultimoKm).toBe(15000);
    expect(cal.menor.proximoKm).toBe(20000);
    expect(cal.mayor.proximoKm).toBe(30000);
  });

  it('el estado general es el peor de los dos', () => {
    // menor al dia (proximo 15000, faltan 4000) pero mayor critico (proximo 15000, ya en 15200)
    const cal = calcularCalendario(15200, 10000, 0);
    expect(cal.menor.estado).toBe('critico');
    expect(cal.estado).toBe('critico');
  });
});

describe('claveAlerta', () => {
  it('cambia cuando cambia el nivel o la marca, para poder volver a avisar', () => {
    const proximo = calcularServicio('menor', 5000, 14600, 10000);
    const critico = calcularServicio('menor', 5000, 15100, 10000);
    expect(claveAlerta(proximo)).toBe('proximo:15000');
    expect(claveAlerta(critico)).toBe('critico:15000');
    const siguiente = calcularServicio('menor', 5000, 15100, 15000);
    expect(claveAlerta(siguiente)).toBeNull();
  });
});

describe('kilometrajeRequeridoPara', () => {
  it('menor y mayor lo piden; correctivo no', () => {
    expect(kilometrajeRequeridoPara('menor')).toBe(true);
    expect(kilometrajeRequeridoPara('mayor')).toBe(true);
    expect(kilometrajeRequeridoPara('correctivo')).toBe(false);
  });
});
