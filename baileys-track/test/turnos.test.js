// Pruebas de turnos.js (pedidos seguidos y límite de Groq). Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTurnos } from '../turnos.js';

const T0 = 1_800_000_000_000;
const COSTO = 3600;

test('con uso normal nadie espera', () => {
  const turnos = crearTurnos();
  for (let i = 0; i < 20; i++) assert.equal(turnos.reservar(COSTO, T0 + i * 30_000), 0);
});

test('en una ráfaga, los primeros salen enseguida y el resto espera en orden', () => {
  const turnos = crearTurnos();
  const salidas = Array.from({ length: 8 }, (_, i) => i * 1000 + turnos.reservar(COSTO, T0 + i * 1000));
  assert.deepEqual(salidas.slice(0, 4), [0, 1000, 2000, 3000]); // dos por modelo
  assert.ok(salidas[4] > 4000, 'el quinto tenía que esperar');
  for (let i = 1; i < salidas.length; i++) assert.ok(salidas[i] >= salidas[i - 1], 'alguien se adelantó');
});

test('nunca manda más de lo que Groq acepta', () => {
  const turnos = crearTurnos();
  const groq = [0, 1].map(() => ({ saldo: 8000, ts: T0 })); // el principal y el de respaldo
  for (let i = 0; i < 12; i++) {
    const t = T0 + i * 700;
    const espera = turnos.reservar(COSTO, t);
    if (espera === null) continue;
    const sale = t + espera;
    const entra = groq.some((m) => {
      m.saldo = Math.min(8000, m.saldo + ((sale - m.ts) * 8000) / 60_000);
      m.ts = sale;
      if (m.saldo < COSTO) return false;
      m.saldo -= COSTO * 0.8;
      return true;
    });
    assert.ok(entra, `el pedido ${i} habría sido rechazado`);
  }
});

test('si la espera sería demasiado larga lo dice, y no le saca el turno a los demás', () => {
  const turnos = crearTurnos({ maxEsperaMs: 30_000 });
  const esperas = Array.from({ length: 30 }, () => turnos.reservar(COSTO, T0));
  assert.ok(esperas.includes(null));
  assert.ok(esperas.filter((e) => e !== null).every((e) => e <= 30_000));
  assert.equal(turnos.reservar(COSTO, T0 + 120_000), 0); // dos minutos después, todo normal
});

test('un pedido más grande que el límite espera, pero sale; con 0 no hay turnos', () => {
  const turnos = crearTurnos();
  assert.equal(turnos.reservar(50_000, T0), 0);
  assert.ok(turnos.reservar(50_000, T0 + 1000) !== null);
  const sinLimite = crearTurnos({ tokensPorMinuto: 0 });
  for (let i = 0; i < 50; i++) assert.equal(sinLimite.reservar(COSTO, T0), 0);
});
